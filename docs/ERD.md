# MedFlow Database Schema & Entity-Relationship Diagram

This document reflects the Prisma schema in [backend/prisma/schema.prisma](../backend/prisma/schema.prisma) and the PostgreSQL concurrency/integrity constraints appended in [migration.sql](../backend/prisma/migrations/20261228204429_init/migration.sql).

## Entity-Relationship Diagram (Mermaid)

```mermaid
erDiagram
    branches ||--o{ users : "assigns staff"
    branches ||--o{ patients : "registers"
    branches ||--o{ doctor_sessions : "hosts"
    branches ||--o{ appointments : "tracks"
    branches ||--o{ lab_orders : "processes"
    branches ||--o{ invoices : "bills"

    users ||--o| patients : "links portal account"
    users ||--o| doctors : "links doctor profile"
    users ||--o{ lab_orders : "collects"
    users ||--o{ lab_orders : "processes"
    users ||--o{ lab_orders : "approves"
    users ||--o{ payments : "records"
    users ||--o{ notifications : "receives"
    users ||--o{ audit_logs : "performs"

    doctors ||--o{ doctor_sessions : "leads"
    doctors ||--o{ lab_orders : "orders"

    patients ||--o{ appointments : "books"
    patients ||--o{ lab_orders : "has"
    patients ||--o{ invoices : "owes"
    patients ||--o{ notifications : "notified"

    doctor_sessions ||--o{ appointments : "contains"

    diagnostic_tests ||--o{ lab_orders : "defines assay"

    invoices ||--o{ payments : "records ledger"

    branches {
        text id PK
        text name
        text code UK
        text address
        timestamp created_at
    }

    users {
        text id PK
        text email UK
        text password_hash
        Role role
        text full_name
        text branch_id FK "nullable"
        timestamp created_at
    }

    patients {
        text id PK
        text mrn UK
        text user_id FK "unique nullable"
        text phone_normalized UK
        text full_name
        timestamp dob "nullable"
        text gender "nullable"
        text registered_branch_id FK
        timestamp created_at
    }

    doctors {
        text id PK
        text user_id FK "unique"
        text specialty
        decimal consultation_fee
        int avg_consult_mins
        boolean active
    }

    doctor_sessions {
        text id PK
        text doctor_id FK
        text branch_id FK
        date session_date
        text start_time
        text end_time
        int max_patients
        SessionStatus status
        int current_token
        text cancel_reason "nullable"
        int version
        timestamp created_at
    }

    appointments {
        text id PK
        text session_id FK
        text patient_id FK
        text branch_id FK
        int token_number
        text slot_time "nullable"
        AppointmentStatus status
        boolean priority_reschedule
        text idempotency_key UK "nullable"
        int version
        timestamp created_at
    }

    diagnostic_tests {
        text id PK
        text code UK
        text name
        text department
        decimal fee
        int turnaround_hours
    }

    lab_orders {
        text id PK
        text patient_id FK
        text branch_id FK
        text doctor_id FK "nullable"
        text test_id FK
        text sample_barcode UK
        LabOrderStatus status
        jsonb result_payload "nullable"
        text rejection_reason "nullable"
        text collected_by FK "nullable"
        text processed_by FK "nullable"
        text approved_by FK "nullable"
        timestamp published_at "nullable"
        int version
        timestamp created_at
    }

    invoices {
        text id PK
        text patient_id FK
        text branch_id FK
        InvoiceRefType reference_type
        text reference_id
        decimal subtotal
        decimal discount
        decimal total_due
        decimal paid_amount
        InvoiceStatus status
        int version
        timestamp created_at
    }

    payments {
        text id PK
        text invoice_id FK
        decimal amount
        PaymentMethod method
        text idempotency_key UK
        text recorded_by FK
        text note "nullable"
        timestamp created_at
    }

    notifications {
        text id PK
        text recipient_user_id FK "nullable"
        text patient_id FK "nullable"
        NotificationChannel channel
        text event_type
        jsonb payload_json
        NotificationStatus status
        timestamp created_at
    }

    audit_logs {
        text id PK
        text actor_id FK
        Role actor_role
        text entity_type
        text entity_id
        text action
        text reason "nullable"
        jsonb before_json "nullable"
        jsonb after_json "nullable"
        timestamp created_at
    }
```

## Concurrency & Integrity Constraints

PostgreSQL enforces critical domain invariants directly at the database layer so even racing transactions or buggy clients cannot corrupt state:

### 1. Partial Unique Indexes (Double-Booking Guards)

Allows patients to rebook a session if a prior appointment was `CANCELLED`, while guaranteeing uniqueness across all active appointments:

```sql
CREATE UNIQUE INDEX "uniq_active_session_token"
  ON "appointments" ("session_id", "token_number")
  WHERE "status" NOT IN ('CANCELLED');

CREATE UNIQUE INDEX "uniq_active_patient_session"
  ON "appointments" ("session_id", "patient_id")
  WHERE "status" NOT IN ('CANCELLED');
```

### 2. CHECK Constraints (Financial & Capacity Invariants)

Prevents negative fees, discounts exceeding subtotals, mismatched totals, overpayments, negative paid balances, or invalid session capacities:

```sql
ALTER TABLE "invoices"
  ADD CONSTRAINT "chk_invoice_amounts"
  CHECK (
    "subtotal" >= 0
    AND "discount" >= 0
    AND "discount" <= "subtotal"
    AND "total_due" = "subtotal" - "discount"
    AND "paid_amount" >= 0
    AND "paid_amount" <= "total_due"
  );

ALTER TABLE "doctor_sessions"
  ADD CONSTRAINT "chk_session_capacity"
  CHECK ("max_patients" > 0 AND "current_token" >= 0);
```

### 3. Additional Application + Schema Guards

- **Row-level locking (`SELECT ... FOR UPDATE`):** Serializes concurrent appointment bookings, emergency session cancellations, invoice discounts, payments, and refunds inside interactive Prisma transactions (`maxWait: 10000`, `timeout: 15000`).
- **Optimistic locking (`version`):** `doctor_sessions`, `appointments`, `lab_orders`, and `invoices` carry an integer `version` column. Conditional updates (`WHERE id = ... AND version = ...`) reject stale writes with HTTP **`409 VERSION_CONFLICT`** and return the latest record in `error.details.current`.
- **Idempotency uniqueness:** `appointments.idempotency_key` (nullable unique) and `payments.idempotency_key` (required unique) enforce safe retries with HTTP `200` and response header `X-Idempotent-Replay: true`.
- **Cross-entity uniqueness:** `invoices(reference_type, reference_id)` prevents duplicate billing for the same appointment or lab order.
- **Global MRN deduplication:** `patients.mrn` and `patients.phone_normalized` (`+8801XXXXXXXXX`) are globally unique across all branches.
