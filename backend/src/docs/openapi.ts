const errorResponse = (description: string) => ({
  description,
  content: {
    "application/json": {
      schema: { $ref: "#/components/schemas/ErrorResponse" },
    },
  },
});

const idempotencyHeaderParam = {
  in: "header",
  name: "Idempotency-Key",
  required: false,
  schema: { type: "string", maxLength: 128 },
  description: "Client-generated unique key to safely retry mutations without duplicates.",
};

const requiredIdempotencyHeaderParam = {
  ...idempotencyHeaderParam,
  required: true,
  description: "Required unique key to ensure exactly-once payment/refund processing.",
};

const replayHeader = {
  "X-Idempotent-Replay": {
    schema: { type: "string", enum: ["true"] },
    description: "Returned on HTTP 200 when a request is served from an existing Idempotency-Key.",
  },
};

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "MedFlow API",
    version: "1.0.0",
    description:
      "Multi-branch healthcare & diagnostic center platform API featuring RBAC, global MRN registry, FOR UPDATE double-booking protection, optimistic locking (`version`), atomic emergency session cancellations, idempotent billing/refunds, role-gated lab state machine, zero-PII SSE queue streaming, SQL-aggregated analytics, and append-only audit logs.\n\n**Demo seed accounts** (all use password `Demo@1234`):\n- `admin@medflow.local` (ADMIN)\n- `doctor1@medflow.local` (DOCTOR - DHM)\n- `doctor2@medflow.local` (DOCTOR - UTR)\n- `reception@medflow.local` (RECEPTIONIST - DHM)\n- `labtech@medflow.local` (LAB_TECH - DHM)\n- `pathologist@medflow.local` (PATHOLOGIST - DHM)\n- `patient1@medflow.local` (PATIENT - `MED-2026-0001`)",
  },
  servers: [
    { url: "http://localhost:4000", description: "Local development server" },
    { url: "/", description: "Current host" },
  ],
  tags: [
    { name: "Health" },
    { name: "Auth" },
    { name: "Reference" },
    { name: "Patients" },
    { name: "Sessions" },
    { name: "Appointments" },
    { name: "Public Queue" },
    { name: "Notifications" },
    { name: "Lab Orders" },
    { name: "Billing" },
    { name: "Analytics & Audit" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
    schemas: {
      ErrorResponse: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: {
              code: { type: "string", example: "VERSION_CONFLICT" },
              message: { type: "string", example: "Record was modified by another user. Refresh and retry." },
              details: { nullable: true },
            },
            required: ["code", "message"],
          },
        },
      },
      Pagination: {
        type: "object",
        properties: {
          page: { type: "integer", example: 1 },
          limit: { type: "integer", example: 20 },
          total: { type: "integer", example: 3 },
          totalPages: { type: "integer", example: 1 },
        },
      },
      Role: {
        type: "string",
        enum: ["ADMIN", "DOCTOR", "RECEPTIONIST", "LAB_TECH", "PATHOLOGIST", "PATIENT"],
      },
      SessionStatus: {
        type: "string",
        enum: ["OPEN", "DELAYED", "CANCELLED", "COMPLETED"],
      },
      AppointmentStatus: {
        type: "string",
        enum: ["CONFIRMED", "CHECKED_IN", "IN_CONSULTATION", "COMPLETED", "NO_SHOW", "CANCELLED"],
      },
      LabOrderStatus: {
        type: "string",
        enum: [
          "ORDERED",
          "SAMPLE_COLLECTED",
          "IN_PROCESSING",
          "PENDING_REVIEW",
          "APPROVED_PUBLISHED",
          "REJECTED",
        ],
      },
      InvoiceStatus: {
        type: "string",
        enum: ["UNPAID", "PARTIAL", "PAID", "REFUNDED"],
      },
      PaymentMethod: {
        type: "string",
        enum: ["CASH", "CARD", "MOBILE_BANKING"],
      },
      QueueSnapshot: {
        type: "object",
        description: "Strictly ZERO-PII waiting room snapshot.",
        properties: {
          sessionId: { type: "string", format: "uuid" },
          branchId: { type: "string", format: "uuid" },
          branchName: { type: "string", example: "Dhanmondi Main Center" },
          doctorName: { type: "string", example: "Dr. Nadia Rahman" },
          specialty: { type: "string", example: "Cardiology" },
          sessionDate: { type: "string", format: "date", example: "2026-12-28" },
          startTime: { type: "string", example: "09:00" },
          endTime: { type: "string", example: "13:00" },
          status: { $ref: "#/components/schemas/SessionStatus" },
          cancelReason: { type: "string", nullable: true },
          currentToken: { type: "integer", example: 1 },
          nextToken: { type: "integer", nullable: true, example: 2 },
          waitingCount: { type: "integer", example: 2 },
          checkedInCount: { type: "integer", example: 1 },
          activeTokensCount: { type: "integer", example: 3 },
          maxPatients: { type: "integer", example: 10 },
          avgConsultMins: { type: "integer", example: 15 },
          estWaitMins: { type: "integer", example: 30 },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
    },
  },
  paths: {
    "/api/health": {
      get: {
        tags: ["Health"],
        summary: "Check API and PostgreSQL database health",
        responses: {
          200: {
            description: "Healthy",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    status: { type: "string", example: "ok" },
                    db: { type: "string", example: "connected" },
                    timestamp: { type: "string", format: "date-time" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/api/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Public patient self-registration",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["fullName", "email", "password", "phone"],
                properties: {
                  fullName: { type: "string", example: "Nusrat Jahan" },
                  email: { type: "string", format: "email", example: "nusrat@example.com" },
                  password: { type: "string", minLength: 8, example: "StrongPass@123" },
                  phone: { type: "string", example: "01711223344" },
                  dob: { type: "string", format: "date", example: "1995-03-14" },
                  gender: { type: "string", example: "Female" },
                  branchId: { type: "string", format: "uuid" },
                },
              },
            },
          },
        },
        responses: {
          201: { description: "Patient registered and JWT issued" },
          400: errorResponse("Validation error or invalid phone number"),
          404: errorResponse("Selected branch not found"),
          409: errorResponse("Email or phone already registered"),
        },
      },
    },
    "/api/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Authenticate with email and password",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", format: "email", example: "admin@medflow.local" },
                  password: { type: "string", example: "Demo@1234" },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "JWT token and sanitized user profile" },
          400: errorResponse("Validation error or malformed JSON"),
          401: errorResponse("Invalid email or password"),
        },
      },
    },
    "/api/auth/me": {
      get: {
        tags: ["Auth"],
        summary: "Get current authenticated user profile",
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: "Current user profile with branch/doctor/patient context" },
          401: errorResponse("Missing or invalid token"),
          404: errorResponse("User account not found"),
        },
      },
    },
    "/api/branches": {
      get: {
        tags: ["Reference"],
        summary: "List all diagnostic center branches",
        responses: { 200: { description: "Branch list" } },
      },
    },
    "/api/doctors": {
      get: {
        tags: ["Reference"],
        summary: "List active doctors",
        parameters: [
          { in: "query", name: "branchId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "specialty", schema: { type: "string" } },
        ],
        responses: {
          200: { description: "Doctor list" },
          400: errorResponse("Invalid query parameter"),
        },
      },
    },
    "/api/tests": {
      get: {
        tags: ["Reference"],
        summary: "List diagnostic test catalog",
        responses: { 200: { description: "Diagnostic tests" } },
      },
    },
    "/api/patients": {
      get: {
        tags: ["Patients"],
        summary: "Search global patient registry (staff/admin)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "page", schema: { type: "integer", minimum: 1, default: 1 } },
          { in: "query", name: "limit", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
          { in: "query", name: "q", schema: { type: "string" }, description: "Search MRN, normalized phone, or full name" },
        ],
        responses: {
          200: { description: "Paginated patients" },
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden (patients cannot list registry)"),
        },
      },
      post: {
        tags: ["Patients"],
        summary: "Register a new patient in global registry (ADMIN, RECEPTIONIST)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["fullName", "phone"],
                properties: {
                  fullName: { type: "string", example: "Tariq Mahmud" },
                  phone: { type: "string", example: "01712345678" },
                  dob: { type: "string", format: "date", example: "1990-08-15" },
                  gender: { type: "string", example: "Male" },
                  registeredBranchId: { type: "string", format: "uuid" },
                },
              },
            },
          },
        },
        responses: {
          201: { description: "Patient created with unique MRN" },
          400: errorResponse("Validation error or invalid phone"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
          404: errorResponse("Branch not found"),
          409: errorResponse("Phone already exists in global registry"),
        },
      },
    },
    "/api/patients/{mrn}/history": {
      get: {
        tags: ["Patients"],
        summary: "Cross-branch patient history (appointments, lab orders, invoices)",
        description:
          "PATIENT callers can only view their own MRN and receive `resultPayload: null` for any non-published lab order.",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "path", name: "mrn", required: true, schema: { type: "string", example: "MED-2026-0001" } },
        ],
        responses: {
          200: { description: "Cross-branch history" },
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden (cross-patient access blocked)"),
          404: errorResponse("Patient not found"),
        },
      },
    },
    "/api/sessions": {
      get: {
        tags: ["Sessions"],
        summary: "List doctor sessions with booked/remaining counts",
        parameters: [
          { in: "query", name: "branchId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "doctorId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "date", schema: { type: "string", format: "date" } },
          { in: "query", name: "status", schema: { $ref: "#/components/schemas/SessionStatus" } },
        ],
        responses: {
          200: { description: "Sessions list" },
          400: errorResponse("Invalid query parameter"),
        },
      },
      post: {
        tags: ["Sessions"],
        summary: "Create a doctor session (ADMIN)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["doctorId", "branchId", "sessionDate", "startTime", "endTime", "maxPatients"],
                properties: {
                  doctorId: { type: "string", format: "uuid" },
                  branchId: { type: "string", format: "uuid" },
                  sessionDate: { type: "string", format: "date", example: "2027-01-15" },
                  startTime: { type: "string", example: "09:00" },
                  endTime: { type: "string", example: "13:00" },
                  maxPatients: { type: "integer", minimum: 1, example: 15 },
                },
              },
            },
          },
        },
        responses: {
          201: { description: "Session created" },
          400: errorResponse("Validation error"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
          404: errorResponse("Doctor or branch not found"),
        },
      },
    },
    "/api/sessions/{id}/status": {
      patch: {
        tags: ["Sessions"],
        summary: "Update session status with optimistic locking (ADMIN, owning DOCTOR)",
        description: "Emergency cancellation must use `POST /api/sessions/{id}/cancel`.",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["version", "status"],
                properties: {
                  version: { type: "integer", minimum: 1, example: 1, description: "Current optimistic locking version" },
                  status: { type: "string", enum: ["OPEN", "DELAYED", "COMPLETED"] },
                  reason: { type: "string", example: "Running 20 minutes behind schedule" },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Session updated and SSE broadcast sent" },
          400: errorResponse("Validation error or attempted CANCELLED via status endpoint"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden (doctor does not own session)"),
          404: errorResponse("Session not found"),
          409: errorResponse("VERSION_CONFLICT or session already CANCELLED"),
        },
      },
    },
    "/api/sessions/{id}/cancel": {
      post: {
        tags: ["Sessions"],
        summary: "Atomic emergency session cancellation (ADMIN, owning DOCTOR)",
        description:
          "Locks the session row (`FOR UPDATE`), cancels active appointments with `priorityReschedule=true`, queues IN_APP + SMS notifications, writes one audit log, and broadcasts SSE `SESSION_CANCELLED`.",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["reason"],
                properties: {
                  reason: { type: "string", minLength: 5, example: "Emergency ward duty" },
                  version: { type: "integer", minimum: 1, description: "Optional optimistic locking version" },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Session cancelled and affected appointments flagged" },
          400: errorResponse("Validation error"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden (doctor does not own session)"),
          404: errorResponse("Session not found"),
          409: errorResponse("VERSION_CONFLICT or already CANCELLED/COMPLETED"),
        },
      },
    },
    "/api/appointments": {
      get: {
        tags: ["Appointments"],
        summary: "List appointments scoped by caller role",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "sessionId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "branchId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "status", schema: { $ref: "#/components/schemas/AppointmentStatus" } },
          { in: "query", name: "date", schema: { type: "string", format: "date" } },
          { in: "query", name: "page", schema: { type: "integer", minimum: 1, default: 1 } },
          { in: "query", name: "limit", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          200: { description: "Paginated appointments" },
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
        },
      },
      post: {
        tags: ["Appointments"],
        summary: "Book an appointment with FOR UPDATE double-booking protection",
        security: [{ bearerAuth: [] }],
        parameters: [idempotencyHeaderParam],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["sessionId"],
                properties: {
                  sessionId: { type: "string", format: "uuid" },
                  patientId: { type: "string", format: "uuid", description: "Required for ADMIN/RECEPTIONIST; omitted or self for PATIENT" },
                  idempotencyKey: { type: "string", maxLength: 128 },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: "Idempotent replay of previously created booking",
            headers: replayHeader,
          },
          201: { description: "Appointment and UNPAID invoice created atomically" },
          400: errorResponse("Validation error or missing patientId for staff"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden (booking for another patient)"),
          404: errorResponse("Session or patient not found"),
          409: errorResponse("SESSION_FULL, DUPLICATE_BOOKING, SESSION_NOT_OPEN, or concurrency conflict"),
        },
      },
    },
    "/api/appointments/{id}/status": {
      patch: {
        tags: ["Appointments"],
        summary: "Transition appointment status with optimistic locking",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["status", "version"],
                properties: {
                  status: { $ref: "#/components/schemas/AppointmentStatus" },
                  version: { type: "integer", minimum: 1, example: 1 },
                  reason: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Appointment updated and SSE QUEUE_UPDATED broadcast" },
          400: errorResponse("Validation error"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
          404: errorResponse("Appointment not found"),
          409: errorResponse("VERSION_CONFLICT"),
          422: errorResponse("INVALID_TRANSITION"),
        },
      },
    },
    "/api/queue/snapshot/{sessionId}": {
      get: {
        tags: ["Public Queue"],
        summary: "Get zero-PII waiting room snapshot",
        parameters: [{ in: "path", name: "sessionId", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: {
            description: "Zero-PII snapshot",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/QueueSnapshot" },
              },
            },
          },
          404: errorResponse("Session not found"),
        },
      },
    },
    "/api/queue/stream/{sessionId}": {
      get: {
        tags: ["Public Queue"],
        summary: "Subscribe to live zero-PII Server-Sent Events (SSE) queue updates",
        parameters: [{ in: "path", name: "sessionId", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: {
            description: "SSE stream emitting `snapshot`, `APPOINTMENT_BOOKED`, `QUEUE_UPDATED`, `SESSION_UPDATED`, and `SESSION_CANCELLED` events with zero PII.",
            content: {
              "text/event-stream": {
                schema: { type: "string" },
              },
            },
          },
          404: errorResponse("Session not found"),
        },
      },
    },
    "/api/notifications": {
      get: {
        tags: ["Notifications"],
        summary: "List simulated IN_APP / SMS notifications scoped by role",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "patientId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "eventType", schema: { type: "string" } },
          { in: "query", name: "limit", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
        ],
        responses: {
          200: { description: "Notification list" },
          401: errorResponse("Unauthorized"),
        },
      },
    },
    "/api/lab-orders": {
      get: {
        tags: ["Lab Orders"],
        summary: "List diagnostic lab orders (unapproved resultPayload masked for PATIENT/DOCTOR)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "status", schema: { $ref: "#/components/schemas/LabOrderStatus" } },
          { in: "query", name: "branchId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "patientId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "sampleBarcode", schema: { type: "string" } },
          { in: "query", name: "q", schema: { type: "string" } },
          { in: "query", name: "page", schema: { type: "integer", minimum: 1, default: 1 } },
          { in: "query", name: "limit", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          200: { description: "Paginated lab orders" },
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden (cross-branch access blocked)"),
        },
      },
      post: {
        tags: ["Lab Orders"],
        summary: "Create a lab order and UNPAID invoice atomically (ADMIN, RECEPTIONIST, DOCTOR)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["patientId", "testId"],
                properties: {
                  patientId: { type: "string", format: "uuid" },
                  testId: { type: "string", format: "uuid" },
                  branchId: { type: "string", format: "uuid" },
                  doctorId: { type: "string", format: "uuid" },
                },
              },
            },
          },
        },
        responses: {
          201: { description: "Lab order and invoice created" },
          400: errorResponse("Validation error or missing branchId"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
          404: errorResponse("Patient, branch, test, or doctor not found"),
        },
      },
    },
    "/api/lab-orders/{id}": {
      get: {
        tags: ["Lab Orders"],
        summary: "Get single lab order (masks unapproved results for PATIENT/DOCTOR)",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: { description: "Lab order detail" },
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
          404: errorResponse("Lab order not found"),
        },
      },
    },
    "/api/lab-orders/{id}/transition": {
      patch: {
        tags: ["Lab Orders"],
        summary: "Advance lab order state machine with optimistic locking (LAB_TECH / PATHOLOGIST)",
        description:
          "Clinical separation of duties: `LAB_TECH` performs `ORDERED -> SAMPLE_COLLECTED -> IN_PROCESSING -> PENDING_REVIEW` and `REJECTED -> IN_PROCESSING`. Only `PATHOLOGIST` can perform `PENDING_REVIEW -> APPROVED_PUBLISHED` or `REJECTED`.",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["targetStatus", "version"],
                properties: {
                  targetStatus: { $ref: "#/components/schemas/LabOrderStatus" },
                  version: { type: "integer", minimum: 1, example: 1 },
                  resultPayload: {
                    type: "object",
                    additionalProperties: true,
                    example: { Hemoglobin: "14.1 g/dL", Impression: "Normal" },
                  },
                  rejectionReason: {
                    type: "string",
                    example: "Hemolyzed sample; please re-run assay.",
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Lab order transitioned" },
          400: errorResponse("Missing resultPayload or rejectionReason"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("FORBIDDEN_ROLE_TRANSITION or cross-branch access"),
          404: errorResponse("Lab order not found"),
          409: errorResponse("VERSION_CONFLICT (includes current record in details)"),
          422: errorResponse("INVALID_STATE_TRANSITION"),
        },
      },
    },
    "/api/invoices": {
      get: {
        tags: ["Billing"],
        summary: "List invoices with payment ledger and computed balanceDue",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "branchId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "status", schema: { $ref: "#/components/schemas/InvoiceStatus" } },
          { in: "query", name: "referenceType", schema: { type: "string", enum: ["APPOINTMENT", "LAB_ORDER"] } },
          { in: "query", name: "patientId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "q", schema: { type: "string" } },
          { in: "query", name: "page", schema: { type: "integer", minimum: 1, default: 1 } },
          { in: "query", name: "limit", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
        ],
        responses: {
          200: { description: "Paginated invoices" },
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
        },
      },
    },
    "/api/invoices/{id}": {
      get: {
        tags: ["Billing"],
        summary: "Get invoice detail with payment ledger",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: { description: "Invoice detail" },
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
          404: errorResponse("Invoice not found"),
        },
      },
    },
    "/api/invoices/{id}/discount": {
      patch: {
        tags: ["Billing"],
        summary: "Apply or update invoice discount (FOR UPDATE + optimistic lock)",
        security: [{ bearerAuth: [] }],
        parameters: [{ in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["discount", "version", "reason"],
                properties: {
                  discount: { type: "number", minimum: 0, example: 200 },
                  version: { type: "integer", minimum: 1, example: 1 },
                  reason: { type: "string", minLength: 3, example: "Senior citizen discount" },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "Discount updated" },
          400: errorResponse("INVALID_DISCOUNT (exceeds subtotal or reduces below paidAmount)"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
          404: errorResponse("Invoice not found"),
          409: errorResponse("VERSION_CONFLICT"),
        },
      },
    },
    "/api/invoices/{id}/payments": {
      post: {
        tags: ["Billing"],
        summary: "Record an idempotent full or partial payment",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          requiredIdempotencyHeaderParam,
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["amount", "method"],
                properties: {
                  amount: { type: "number", exclusiveMinimum: 0, example: 500 },
                  method: { $ref: "#/components/schemas/PaymentMethod" },
                  note: { type: "string", example: "Partial counter deposit" },
                  idempotencyKey: { type: "string", maxLength: 128 },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: "Idempotent replay of existing payment",
            headers: replayHeader,
          },
          201: { description: "Payment recorded" },
          400: errorResponse("IDEMPOTENCY_KEY_REQUIRED or OVERPAYMENT_REJECTED"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
          404: errorResponse("Invoice not found"),
          409: errorResponse("IDEMPOTENCY_KEY_REUSED on a different invoice"),
        },
      },
    },
    "/api/invoices/{id}/refunds": {
      post: {
        tags: ["Billing"],
        summary: "Record an idempotent refund (negative ledger entry)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } },
          requiredIdempotencyHeaderParam,
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["amount", "method", "reason"],
                properties: {
                  amount: { type: "number", exclusiveMinimum: 0, example: 200 },
                  method: { $ref: "#/components/schemas/PaymentMethod" },
                  reason: { type: "string", minLength: 5, example: "Session cancelled by doctor" },
                  idempotencyKey: { type: "string", maxLength: 128 },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: "Idempotent replay of existing refund",
            headers: replayHeader,
          },
          201: { description: "Refund recorded" },
          400: errorResponse("IDEMPOTENCY_KEY_REQUIRED or REFUND_EXCEEDS_PAID"),
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden"),
          404: errorResponse("Invoice not found"),
          409: errorResponse("IDEMPOTENCY_KEY_REUSED on a different invoice"),
        },
      },
    },
    "/api/analytics/overview": {
      get: {
        tags: ["Analytics & Audit"],
        summary: "Executive multi-branch KPI overview (ADMIN)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "branchId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "dateFrom", schema: { type: "string", format: "date" } },
          { in: "query", name: "dateTo", schema: { type: "string", format: "date" } },
        ],
        responses: {
          200: { description: "Aggregated branch, financial, lab, and doctor KPIs" },
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden (ADMIN only)"),
        },
      },
    },
    "/api/audit-logs": {
      get: {
        tags: ["Analytics & Audit"],
        summary: "Read append-only audit logs (ADMIN only, no POST/PATCH/DELETE)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "entityType", schema: { type: "string" } },
          { in: "query", name: "entityId", schema: { type: "string" } },
          { in: "query", name: "actorRole", schema: { $ref: "#/components/schemas/Role" } },
          { in: "query", name: "action", schema: { type: "string" } },
          { in: "query", name: "dateFrom", schema: { type: "string", format: "date" } },
          { in: "query", name: "dateTo", schema: { type: "string", format: "date" } },
          { in: "query", name: "page", schema: { type: "integer", minimum: 1, default: 1 } },
          { in: "query", name: "limit", schema: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
        ],
        responses: {
          200: { description: "Paginated audit logs" },
          401: errorResponse("Unauthorized"),
          403: errorResponse("Forbidden (ADMIN only)"),
        },
      },
    },
  },
};
