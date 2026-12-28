export type Role =
  | "ADMIN"
  | "DOCTOR"
  | "RECEPTIONIST"
  | "LAB_TECH"
  | "PATHOLOGIST"
  | "PATIENT";

export type SessionStatus = "OPEN" | "DELAYED" | "CANCELLED" | "COMPLETED";

export type AppointmentStatus =
  | "CONFIRMED"
  | "CHECKED_IN"
  | "IN_CONSULTATION"
  | "COMPLETED"
  | "NO_SHOW"
  | "CANCELLED";

export type LabOrderStatus =
  | "ORDERED"
  | "SAMPLE_COLLECTED"
  | "IN_PROCESSING"
  | "PENDING_REVIEW"
  | "APPROVED_PUBLISHED"
  | "REJECTED";

export type InvoiceRefType = "APPOINTMENT" | "LAB_ORDER";
export type InvoiceStatus = "UNPAID" | "PARTIAL" | "PAID" | "REFUNDED";
export type PaymentMethod = "CASH" | "CARD" | "MOBILE_BANKING";

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string;
  createdAt?: string;
}

export interface User {
  id: string;
  email: string;
  role: Role;
  fullName: string;
  branchId: string | null;
  branch?: { id: string; code: string; name: string; address?: string } | null;
  doctorId?: string;
  specialty?: string;
  patientId?: string;
  mrn?: string;
  doctorProfile?: {
    id: string;
    specialty: string;
    consultationFee: string | number;
    avgConsultMins: number;
    active: boolean;
  } | null;
  patientProfile?: {
    id: string;
    mrn: string;
    phoneNormalized: string;
    fullName: string;
    dob: string | null;
    gender: string | null;
    registeredBranchId: string;
  } | null;
}

export interface Doctor {
  id: string;
  specialty: string;
  consultationFee: string | number;
  avgConsultMins: number;
  active: boolean;
  user: {
    id: string;
    fullName: string;
    branchId: string | null;
    branch?: { id: string; code: string; name: string } | null;
  };
}

export interface DiagnosticTest {
  id: string;
  code: string;
  name: string;
  department: string;
  fee: string | number;
  turnaroundHours: number;
}

export interface Patient {
  id: string;
  mrn: string;
  fullName: string;
  phoneNormalized: string;
  dob: string | null;
  gender: string | null;
  registeredBranchId: string;
  registeredBranch: { id: string; code: string; name: string };
  createdAt: string;
}

export interface DoctorSession {
  id: string;
  doctorId: string;
  branchId: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  maxPatients: number;
  status: SessionStatus;
  currentToken: number;
  cancelReason: string | null;
  version: number;
  bookedCount: number;
  remainingSlots: number;
  branch: { id: string; code: string; name: string };
  doctor: {
    id: string;
    specialty: string;
    consultationFee: string | number;
    avgConsultMins: number;
    user: { id: string; fullName: string };
  };
}

export interface Appointment {
  id: string;
  sessionId: string;
  patientId: string;
  branchId: string;
  tokenNumber: number;
  slotTime: string | null;
  status: AppointmentStatus;
  priorityReschedule: boolean;
  version: number;
  createdAt: string;
  patient?: { id: string; mrn: string; fullName: string; phoneNormalized: string };
  branch: { id: string; code: string; name: string };
  session: {
    id: string;
    sessionDate: string;
    startTime: string;
    endTime: string;
    status: SessionStatus;
    currentToken?: number;
    doctor: {
      id: string;
      specialty: string;
      user: { fullName: string };
    };
  };
}

export interface ActorSummary {
  id: string;
  fullName: string;
  role: Role;
  email?: string;
}

export interface LabOrder {
  id: string;
  patientId: string;
  branchId: string;
  doctorId: string | null;
  testId: string;
  sampleBarcode: string;
  status: LabOrderStatus;
  resultPayload: Record<string, unknown> | null;
  rejectionReason: string | null;
  publishedAt: string | null;
  version: number;
  createdAt: string;
  patient?: { id: string; mrn: string; fullName: string };
  test: {
    id: string;
    code: string;
    name: string;
    department: string;
    fee?: string | number;
    turnaroundHours?: number;
  };
  branch: { id: string; code: string; name: string };
  doctor?: { id: string; specialty?: string; user: { fullName: string } } | null;
  collectedBy?: ActorSummary | null;
  processedBy?: ActorSummary | null;
  approvedBy?: ActorSummary | null;
}

export interface Payment {
  id: string;
  invoiceId: string;
  amount: number;
  method: PaymentMethod;
  idempotencyKey?: string;
  note: string | null;
  createdAt: string;
  recordedBy?: ActorSummary;
}

export interface Invoice {
  id: string;
  patientId: string;
  branchId: string;
  referenceType: InvoiceRefType;
  referenceId: string;
  subtotal: number;
  discount: number;
  totalDue: number;
  paidAmount: number;
  balanceDue: number;
  status: InvoiceStatus;
  version: number;
  createdAt: string;
  patient?: { id: string; mrn: string; fullName: string };
  branch: { id: string; code: string; name: string };
  payments: Payment[];
}

export interface PatientHistory {
  patient: Patient;
  appointments: Appointment[];
  labOrders: LabOrder[];
  invoices: Array<Omit<Invoice, "balanceDue"> & { balanceDue?: number }>;
}

export interface NotificationItem {
  id: string;
  recipientUserId: string | null;
  patientId: string | null;
  channel: "SMS" | "EMAIL" | "IN_APP";
  eventType: string;
  payloadJson: Record<string, unknown>;
  status: "QUEUED" | "SENT_SIMULATED";
  createdAt: string;
}

export interface QueueSnapshot {
  sessionId: string;
  branchId: string;
  branchName: string;
  doctorName: string;
  specialty: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  status: SessionStatus;
  cancelReason: string | null;
  currentToken: number;
  nextToken: number | null;
  waitingCount: number;
  checkedInCount: number;
  activeTokensCount: number;
  maxPatients: number;
  avgConsultMins: number;
  estWaitMins: number;
  updatedAt: string;
}

export interface AnalyticsOverview {
  summary: {
    totalAppointments: number;
    completedAppointments: number;
    cancelledAppointments: number;
    activeSessions: number;
    cancelledSessions: number;
    totalLabOrders: number;
    pendingLabOrders: number;
    publishedLabOrders: number;
    totalBilled: number;
    totalDiscounts: number;
    totalCollected: number;
    totalRefunded: number;
    outstandingBalance: number;
    avgEstimatedWaitMins: number;
  };
  appointmentsByStatus: Record<string, number>;
  labOrdersByStatus: Record<string, number>;
  branchBreakdown: Array<{
    branchId: string;
    branchCode: string;
    branchName: string;
    appointmentsCount: number;
    activeSessions: number;
    pendingReports: number;
    totalBilled: number;
    totalCollected: number;
    outstandingBalance: number;
  }>;
  doctorActivity: Array<{
    doctorId: string;
    doctorName: string;
    specialty: string;
    sessionsCount: number;
    cancelledSessions: number;
    activeBookings: number;
  }>;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorRole: Role;
  entityType: string;
  entityId: string;
  action: string;
  reason: string | null;
  beforeJson: Record<string, unknown> | null;
  afterJson: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; fullName: string; email: string; role: Role };
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
