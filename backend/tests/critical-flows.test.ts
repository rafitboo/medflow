import bcrypt from "bcryptjs";
import request from "supertest";
import {
  AppointmentStatus,
  InvoiceStatus,
  LabOrderStatus,
  PaymentMethod,
  Role,
  SessionStatus,
} from "@prisma/client";
import { app } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { signToken } from "../src/middleware/auth";

const runId = `${Date.now()}`;
const shortId = runId.slice(-6);

async function snapshotCounts() {
  const [
    branches,
    users,
    doctors,
    patients,
    diagnostic_tests,
    doctor_sessions,
    appointments,
    lab_orders,
    invoices,
    payments,
    notifications,
    audit_logs,
  ] = await Promise.all([
    prisma.branch.count(),
    prisma.user.count(),
    prisma.doctor.count(),
    prisma.patient.count(),
    prisma.diagnosticTest.count(),
    prisma.doctorSession.count(),
    prisma.appointment.count(),
    prisma.labOrder.count(),
    prisma.invoice.count(),
    prisma.payment.count(),
    prisma.notification.count(),
    prisma.auditLog.count(),
  ]);
  return {
    branches,
    users,
    doctors,
    patients,
    diagnostic_tests,
    doctor_sessions,
    appointments,
    lab_orders,
    invoices,
    payments,
    notifications,
    audit_logs,
  };
}

describe("MedFlow API critical flows & OpenAPI docs", () => {
  let baselineCounts: Awaited<ReturnType<typeof snapshotCounts>>;
  let branchId = "";
  let testId = "";

  const createdUserIds: string[] = [];
  const createdDoctorIds: string[] = [];
  const createdPatientIds: string[] = [];
  const createdSessionIds: string[] = [];
  const createdAppointmentIds: string[] = [];
  const createdLabOrderIds: string[] = [];
  const createdInvoiceIds: string[] = [];

  let adminToken = "";
  let receptionToken = "";
  let labTechToken = "";
  let pathologistToken = "";
  let doctorAToken = "";
  let doctorBToken = "";
  let doctorAId = "";
  let doctorBId = "";

  const testPatients: Array<{ id: string; userId: string; mrn: string; token: string }> = [];

  let sessionRaceId = "";
  let sessionIdempId = "";
  let sessionCancelId = "";
  let idempAppointmentId = "";
  let idempInvoiceId = "";
  let labOrderId = "";

  beforeAll(async () => {
    baselineCounts = await snapshotCounts();

    const [branch, diagTest] = await Promise.all([
      prisma.branch.findUniqueOrThrow({ where: { code: "DHM" } }),
      prisma.diagnosticTest.findUniqueOrThrow({ where: { code: "CBC" } }),
    ]);
    branchId = branch.id;
    testId = diagTest.id;

    const passwordHash = await bcrypt.hash("Test@12345", 4);

    const makeUser = async (tag: string, role: Role, withBranch = true) => {
      const user = await prisma.user.create({
        data: {
          email: `itest-${runId}-${tag}@medflow.local`,
          passwordHash,
          role,
          fullName: `ITest ${tag}`,
          branchId: withBranch ? branchId : null,
        },
      });
      createdUserIds.push(user.id);
      return user;
    };

    const [adminUser, receptionUser, labTechUser, pathologistUser, docAUser, docBUser] =
      await Promise.all([
        makeUser("admin", Role.ADMIN, false),
        makeUser("reception", Role.RECEPTIONIST),
        makeUser("labtech", Role.LAB_TECH),
        makeUser("pathologist", Role.PATHOLOGIST),
        makeUser("docA", Role.DOCTOR),
        makeUser("docB", Role.DOCTOR),
      ]);

    const [docA, docB] = await Promise.all([
      prisma.doctor.create({
        data: {
          userId: docAUser.id,
          specialty: "Cardiology",
          consultationFee: 1200,
          avgConsultMins: 15,
        },
      }),
      prisma.doctor.create({
        data: {
          userId: docBUser.id,
          specialty: "Neurology",
          consultationFee: 1000,
          avgConsultMins: 15,
        },
      }),
    ]);
    createdDoctorIds.push(docA.id, docB.id);
    doctorAId = docA.id;
    doctorBId = docB.id;

    adminToken = signToken(adminUser);
    receptionToken = signToken(receptionUser);
    labTechToken = signToken(labTechUser);
    pathologistToken = signToken(pathologistUser);
    doctorAToken = signToken(docAUser);
    doctorBToken = signToken(docBUser);

    for (let i = 1; i <= 5; i++) {
      const pUser = await makeUser(`patient${i}`, Role.PATIENT, false);
      const patient = await prisma.patient.create({
        data: {
          mrn: `MED-IT-${shortId}-${i}`,
          userId: pUser.id,
          phoneNormalized: `+88019${shortId}0${i}`,
          fullName: `ITest Patient ${i}`,
          registeredBranchId: branchId,
        },
      });
      createdPatientIds.push(patient.id);
      testPatients.push({
        id: patient.id,
        userId: pUser.id,
        mrn: patient.mrn,
        token: signToken(pUser),
      });
    }

    const futureDate = new Date("2027-06-15T00:00:00.000Z");
    const [raceSess, idempSess, cancelSess] = await Promise.all([
      prisma.doctorSession.create({
        data: {
          doctorId: doctorAId,
          branchId,
          sessionDate: futureDate,
          startTime: "09:00",
          endTime: "10:00",
          maxPatients: 1,
          status: SessionStatus.OPEN,
        },
      }),
      prisma.doctorSession.create({
        data: {
          doctorId: doctorAId,
          branchId,
          sessionDate: futureDate,
          startTime: "11:00",
          endTime: "13:00",
          maxPatients: 5,
          status: SessionStatus.OPEN,
        },
      }),
      prisma.doctorSession.create({
        data: {
          doctorId: doctorAId,
          branchId,
          sessionDate: futureDate,
          startTime: "15:00",
          endTime: "17:00",
          maxPatients: 5,
          status: SessionStatus.OPEN,
        },
      }),
    ]);

    sessionRaceId = raceSess.id;
    sessionIdempId = idempSess.id;
    sessionCancelId = cancelSess.id;
    createdSessionIds.push(raceSess.id, idempSess.id, cancelSess.id);
  });

  afterAll(async () => {
    try {
      const entityIds = [
        ...createdAppointmentIds,
        ...createdLabOrderIds,
        ...createdInvoiceIds,
        ...createdSessionIds,
        ...createdPatientIds,
        ...createdDoctorIds,
        ...createdUserIds,
      ];

      // Gather any appointments/invoices/labOrders created during tests in case of early failures
      const appts = await prisma.appointment.findMany({
        where: { sessionId: { in: createdSessionIds } },
        select: { id: true },
      });
      const allApptIds = Array.from(new Set([...createdAppointmentIds, ...appts.map((a) => a.id)]));

      const labs = await prisma.labOrder.findMany({
        where: { patientId: { in: createdPatientIds } },
        select: { id: true },
      });
      const allLabIds = Array.from(new Set([...createdLabOrderIds, ...labs.map((l) => l.id)]));

      const invs = await prisma.invoice.findMany({
        where: {
          OR: [
            { id: { in: createdInvoiceIds } },
            { patientId: { in: createdPatientIds } },
            { referenceId: { in: [...allApptIds, ...allLabIds] } },
          ],
        },
        select: { id: true },
      });
      const allInvIds = Array.from(new Set([...createdInvoiceIds, ...invs.map((i) => i.id)]));

      const allEntityIds = Array.from(new Set([...entityIds, ...allApptIds, ...allLabIds, ...allInvIds]));

      // Strict FK-safe cleanup order
      if (allEntityIds.length > 0 || createdUserIds.length > 0) {
        await prisma.auditLog.deleteMany({
          where: {
            OR: [
              { actorId: { in: createdUserIds } },
              { entityId: { in: allEntityIds } },
            ],
          },
        });
      }

      if (createdPatientIds.length > 0 || createdUserIds.length > 0) {
        await prisma.notification.deleteMany({
          where: {
            OR: [
              { patientId: { in: createdPatientIds } },
              { recipientUserId: { in: createdUserIds } },
            ],
          },
        });
      }

      if (allInvIds.length > 0) {
        await prisma.payment.deleteMany({
          where: { invoiceId: { in: allInvIds } },
        });
        await prisma.invoice.deleteMany({
          where: { id: { in: allInvIds } },
        });
      }

      if (allLabIds.length > 0) {
        await prisma.labOrder.deleteMany({
          where: { id: { in: allLabIds } },
        });
      }

      if (allApptIds.length > 0) {
        await prisma.appointment.deleteMany({
          where: { id: { in: allApptIds } },
        });
      }

      if (createdSessionIds.length > 0) {
        await prisma.doctorSession.deleteMany({
          where: { id: { in: createdSessionIds } },
        });
      }

      if (createdDoctorIds.length > 0) {
        await prisma.doctor.deleteMany({
          where: { id: { in: createdDoctorIds } },
        });
      }

      if (createdPatientIds.length > 0) {
        await prisma.patient.deleteMany({
          where: { id: { in: createdPatientIds } },
        });
      }

      if (createdUserIds.length > 0) {
        await prisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }

      const finalCounts = await snapshotCounts();
      expect(finalCounts).toEqual(baselineCounts);
    } finally {
      await prisma.$disconnect();
    }
  });

  it("0. serves OpenAPI 3.0.3 JSON and Swagger UI HTML", async () => {
    const jsonRes = await request(app).get("/api/docs.json");
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.body.openapi).toBe("3.0.3");
    expect(jsonRes.body.paths["/api/appointments"]).toBeDefined();
    expect(jsonRes.body.paths["/api/lab-orders/{id}/transition"]).toBeDefined();
    expect(jsonRes.body.paths["/api/invoices/{id}/refunds"]).toBeDefined();

    const uiRes = await request(app).get("/api/docs/");
    expect(uiRes.status).toBe(200);
    expect(uiRes.headers["content-type"]).toContain("text/html");
  });

  it("1. prevents concurrent double-booking on a 1-slot session (FOR UPDATE + partial unique index)", async () => {
    const responses = await Promise.all(
      testPatients.map((p, idx) =>
        request(app)
          .post("/api/appointments")
          .set("Authorization", `Bearer ${p.token}`)
          .set("Idempotency-Key", `itest-race-${runId}-${idx}`)
          .send({ sessionId: sessionRaceId })
      )
    );

    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(4);
    expect(created[0].body.appointment.tokenNumber).toBe(1);

    createdAppointmentIds.push(created[0].body.appointment.id);
    createdInvoiceIds.push(created[0].body.invoice.id);

    const activeInDb = await prisma.appointment.count({
      where: { sessionId: sessionRaceId, status: { not: AppointmentStatus.CANCELLED } },
    });
    const invoicesInDb = await prisma.invoice.count({
      where: { referenceId: created[0].body.appointment.id },
    });
    expect(activeInDb).toBe(1);
    expect(invoicesInDb).toBe(1);
  });

  it("2. replays identical appointment booking on duplicate Idempotency-Key", async () => {
    const key = `itest-idemp-appt-${runId}`;
    const patient = testPatients[0];

    const first = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${patient.token}`)
      .set("Idempotency-Key", key)
      .send({ sessionId: sessionIdempId });

    expect(first.status).toBe(201);
    idempAppointmentId = first.body.appointment.id;
    idempInvoiceId = first.body.invoice.id;
    createdAppointmentIds.push(idempAppointmentId);
    createdInvoiceIds.push(idempInvoiceId);

    const second = await request(app)
      .post("/api/appointments")
      .set("Authorization", `Bearer ${patient.token}`)
      .set("Idempotency-Key", key)
      .send({ sessionId: sessionIdempId });

    expect(second.status).toBe(200);
    expect(second.headers["x-idempotent-replay"]).toBe("true");
    expect(second.body.appointment.id).toBe(idempAppointmentId);

    const apptCount = await prisma.appointment.count({ where: { idempotencyKey: key } });
    const invCount = await prisma.invoice.count({ where: { referenceId: idempAppointmentId } });
    expect(apptCount).toBe(1);
    expect(invCount).toBe(1);
  });

  it("3. replays idempotent payment and rejects overpayment", async () => {
    const payKey = `itest-pay-${runId}`;

    const first = await request(app)
      .post(`/api/invoices/${idempInvoiceId}/payments`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .set("Idempotency-Key", payKey)
      .send({ amount: 500, method: PaymentMethod.CASH, note: "Initial deposit" });

    expect(first.status).toBe(201);
    expect(first.body.invoice.paidAmount).toBe(500);
    expect(first.body.invoice.status).toBe(InvoiceStatus.PARTIAL);

    const second = await request(app)
      .post(`/api/invoices/${idempInvoiceId}/payments`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .set("Idempotency-Key", payKey)
      .send({ amount: 500, method: PaymentMethod.CASH, note: "Initial deposit" });

    expect(second.status).toBe(200);
    expect(second.headers["x-idempotent-replay"]).toBe("true");
    expect(second.body.payment.id).toBe(first.body.payment.id);

    const overpay = await request(app)
      .post(`/api/invoices/${idempInvoiceId}/payments`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .set("Idempotency-Key", `itest-overpay-${runId}`)
      .send({ amount: 800, method: PaymentMethod.CARD });

    expect(overpay.status).toBe(400);
    expect(overpay.body.error.code).toBe("OVERPAYMENT_REJECTED");

    const dbInvoice = await prisma.invoice.findUniqueOrThrow({ where: { id: idempInvoiceId } });
    const dbPayments = await prisma.payment.count({ where: { invoiceId: idempInvoiceId } });
    expect(Number(dbInvoice.paidAmount)).toBe(500);
    expect(dbInvoice.status).toBe(InvoiceStatus.PARTIAL);
    expect(dbPayments).toBe(1);
  });

  it("4. enforces refund ledger invariants (rejects over-refund, writes negative rows)", async () => {
    const tooBig = await request(app)
      .post(`/api/invoices/${idempInvoiceId}/refunds`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .set("Idempotency-Key", `itest-ref-big-${runId}`)
      .send({ amount: 600, method: PaymentMethod.CASH, reason: "Invalid over-refund test" });

    expect(tooBig.status).toBe(400);
    expect(tooBig.body.error.code).toBe("REFUND_EXCEEDS_PAID");

    const partialRefund = await request(app)
      .post(`/api/invoices/${idempInvoiceId}/refunds`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .set("Idempotency-Key", `itest-ref-1-${runId}`)
      .send({ amount: 200, method: PaymentMethod.CASH, reason: "Partial cancellation refund" });

    expect(partialRefund.status).toBe(201);
    expect(partialRefund.body.payment.amount).toBe(-200);
    expect(partialRefund.body.invoice.paidAmount).toBe(300);
    expect(partialRefund.body.invoice.status).toBe(InvoiceStatus.PARTIAL);

    const finalRefund = await request(app)
      .post(`/api/invoices/${idempInvoiceId}/refunds`)
      .set("Authorization", `Bearer ${receptionToken}`)
      .set("Idempotency-Key", `itest-ref-2-${runId}`)
      .send({ amount: 300, method: PaymentMethod.CASH, reason: "Remaining refund" });

    expect(finalRefund.status).toBe(201);
    expect(finalRefund.body.payment.amount).toBe(-300);
    expect(finalRefund.body.invoice.paidAmount).toBe(0);
    expect(finalRefund.body.invoice.status).toBe(InvoiceStatus.REFUNDED);
  });

  it("5. rejects stale-version optimistic lock conflicts on LabOrder (409 VERSION_CONFLICT)", async () => {
    const created = await request(app)
      .post("/api/lab-orders")
      .set("Authorization", `Bearer ${receptionToken}`)
      .send({
        patientId: testPatients[0].id,
        testId,
        branchId,
        doctorId: doctorAId,
      });

    expect(created.status).toBe(201);
    labOrderId = created.body.labOrder.id;
    createdLabOrderIds.push(labOrderId);
    createdInvoiceIds.push(created.body.invoice.id);
    expect(created.body.labOrder.version).toBe(1);
    expect(created.body.labOrder.status).toBe(LabOrderStatus.ORDERED);

    const collect = await request(app)
      .patch(`/api/lab-orders/${labOrderId}/transition`)
      .set("Authorization", `Bearer ${labTechToken}`)
      .send({ targetStatus: LabOrderStatus.SAMPLE_COLLECTED, version: 1 });

    expect(collect.status).toBe(200);
    expect(collect.body.labOrder.version).toBe(2);
    expect(collect.body.labOrder.status).toBe(LabOrderStatus.SAMPLE_COLLECTED);

    const stale = await request(app)
      .patch(`/api/lab-orders/${labOrderId}/transition`)
      .set("Authorization", `Bearer ${labTechToken}`)
      .send({ targetStatus: LabOrderStatus.IN_PROCESSING, version: 1 });

    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("VERSION_CONFLICT");
    expect(stale.body.error.details.current.version).toBe(2);
  });

  it("6. enforces Lab RBAC separation of duties, state machine, and patient privacy masking", async () => {
    const ownerPatient = testPatients[0];
    const otherPatient = testPatients[1];

    // Owner sees masked unpublished order; another patient gets 403
    const ownView1 = await request(app)
      .get(`/api/lab-orders/${labOrderId}`)
      .set("Authorization", `Bearer ${ownerPatient.token}`);
    expect(ownView1.status).toBe(200);
    expect(ownView1.body.labOrder.resultPayload).toBeNull();

    const otherView = await request(app)
      .get(`/api/lab-orders/${labOrderId}`)
      .set("Authorization", `Bearer ${otherPatient.token}`);
    expect(otherView.status).toBe(403);

    // Pathologist cannot jump SAMPLE_COLLECTED -> APPROVED_PUBLISHED
    const jump = await request(app)
      .patch(`/api/lab-orders/${labOrderId}/transition`)
      .set("Authorization", `Bearer ${pathologistToken}`)
      .send({ targetStatus: LabOrderStatus.APPROVED_PUBLISHED, version: 2 });
    expect(jump.status).toBe(422);
    expect(jump.body.error.code).toBe("INVALID_STATE_TRANSITION");

    // Lab Tech advances SAMPLE_COLLECTED -> IN_PROCESSING -> PENDING_REVIEW
    const proc = await request(app)
      .patch(`/api/lab-orders/${labOrderId}/transition`)
      .set("Authorization", `Bearer ${labTechToken}`)
      .send({ targetStatus: LabOrderStatus.IN_PROCESSING, version: 2 });
    expect(proc.status).toBe(200);

    const payload = { Hemoglobin: "14.5 g/dL", Impression: "Normal CBC" };
    const review = await request(app)
      .patch(`/api/lab-orders/${labOrderId}/transition`)
      .set("Authorization", `Bearer ${labTechToken}`)
      .send({
        targetStatus: LabOrderStatus.PENDING_REVIEW,
        version: proc.body.labOrder.version,
        resultPayload: payload,
      });
    expect(review.status).toBe(200);
    const reviewVersion = review.body.labOrder.version;

    // Patient STILL cannot see resultPayload while PENDING_REVIEW
    const ownView2 = await request(app)
      .get(`/api/lab-orders/${labOrderId}`)
      .set("Authorization", `Bearer ${ownerPatient.token}`);
    expect(ownView2.status).toBe(200);
    expect(ownView2.body.labOrder.resultPayload).toBeNull();

    // Lab Tech cannot approve/publish
    const techApprove = await request(app)
      .patch(`/api/lab-orders/${labOrderId}/transition`)
      .set("Authorization", `Bearer ${labTechToken}`)
      .send({ targetStatus: LabOrderStatus.APPROVED_PUBLISHED, version: reviewVersion });
    expect(techApprove.status).toBe(403);
    expect(techApprove.body.error.code).toBe("FORBIDDEN_ROLE_TRANSITION");

    // Admin cannot approve/publish (clinical separation of duties)
    const adminApprove = await request(app)
      .patch(`/api/lab-orders/${labOrderId}/transition`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ targetStatus: LabOrderStatus.APPROVED_PUBLISHED, version: reviewVersion });
    expect(adminApprove.status).toBe(403);

    // Pathologist approves & publishes
    const pathApprove = await request(app)
      .patch(`/api/lab-orders/${labOrderId}/transition`)
      .set("Authorization", `Bearer ${pathologistToken}`)
      .send({ targetStatus: LabOrderStatus.APPROVED_PUBLISHED, version: reviewVersion });
    expect(pathApprove.status).toBe(200);
    expect(pathApprove.body.labOrder.publishedAt).toBeTruthy();

    // Notification queued & owner patient now sees full resultPayload
    const notifCount = await prisma.notification.count({
      where: {
        patientId: ownerPatient.id,
        eventType: "LAB_REPORT_PUBLISHED",
      },
    });
    expect(notifCount).toBeGreaterThanOrEqual(1);

    const ownView3 = await request(app)
      .get(`/api/lab-orders/${labOrderId}`)
      .set("Authorization", `Bearer ${ownerPatient.token}`);
    expect(ownView3.status).toBe(200);
    expect(ownView3.body.labOrder.resultPayload).toEqual(payload);
  });

  it("7. atomically cancels a doctor session, flags appointments, notifies patients, and audits", async () => {
    const cancelPatients = testPatients.slice(0, 3);
    for (let i = 0; i < cancelPatients.length; i++) {
      const book = await request(app)
        .post("/api/appointments")
        .set("Authorization", `Bearer ${cancelPatients[i].token}`)
        .set("Idempotency-Key", `itest-cancel-book-${runId}-${i}`)
        .send({ sessionId: sessionCancelId });
      expect(book.status).toBe(201);
      createdAppointmentIds.push(book.body.appointment.id);
      createdInvoiceIds.push(book.body.invoice.id);
    }

    // Another doctor cannot cancel Doctor A's session
    const wrongDoctor = await request(app)
      .post(`/api/sessions/${sessionCancelId}/cancel`)
      .set("Authorization", `Bearer ${doctorBToken}`)
      .send({ reason: "Unauthorized attempt" });
    expect(wrongDoctor.status).toBe(403);

    // Doctor A cancels atomically
    const reason = "Emergency ward duty";
    const cancelRes = await request(app)
      .post(`/api/sessions/${sessionCancelId}/cancel`)
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ reason });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.affectedCount).toBe(3);

    const dbSession = await prisma.doctorSession.findUniqueOrThrow({
      where: { id: sessionCancelId },
    });
    expect(dbSession.status).toBe(SessionStatus.CANCELLED);
    expect(dbSession.cancelReason).toBe(reason);

    const dbAppts = await prisma.appointment.findMany({
      where: { sessionId: sessionCancelId },
    });
    expect(dbAppts).toHaveLength(3);
    for (const appt of dbAppts) {
      expect(appt.status).toBe(AppointmentStatus.CANCELLED);
      expect(appt.priorityReschedule).toBe(true);
    }

    for (const p of cancelPatients) {
      const pNotifs = await prisma.notification.count({
        where: { patientId: p.id, eventType: "SESSION_CANCELLED" },
      });
      expect(pNotifs).toBeGreaterThanOrEqual(1);
    }

    const cancelAudit = await prisma.auditLog.findFirst({
      where: {
        entityType: "DOCTOR_SESSION",
        entityId: sessionCancelId,
        action: "SESSION_EMERGENCY_CANCEL",
      },
    });
    expect(cancelAudit).not.toBeNull();
    expect(cancelAudit?.reason).toBe(reason);
  });
});
