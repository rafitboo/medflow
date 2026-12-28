import { PrismaClient, Role, AppointmentStatus, LabOrderStatus, InvoiceRefType, InvoiceStatus, PaymentMethod, NotificationChannel } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash("Demo@1234", 10);

  // 1. Branches (fictional demo centers)
  const dhm = await prisma.branch.upsert({
    where: { code: "DHM" },
    update: {},
    create: {
      code: "DHM",
      name: "Dhanmondi Main Center",
      address: "House 14, Road 7, Dhanmondi, Dhaka",
    },
  });

  const utr = await prisma.branch.upsert({
    where: { code: "UTR" },
    update: {},
    create: {
      code: "UTR",
      name: "Uttara Diagnostic Branch",
      address: "Sector 7, Sonargaon Janapath, Uttara, Dhaka",
    },
  });

  // 2. Demo Role Users (all use Demo@1234)
  const admin = await prisma.user.upsert({
    where: { email: "admin@medflow.local" },
    update: {},
    create: { email: "admin@medflow.local", fullName: "System Administrator", role: Role.ADMIN, passwordHash },
  });

  const doctor1User = await prisma.user.upsert({
    where: { email: "doctor1@medflow.local" },
    update: {},
    create: { email: "doctor1@medflow.local", fullName: "Dr. Nadia Rahman", role: Role.DOCTOR, branchId: dhm.id, passwordHash },
  });

  const doctor2User = await prisma.user.upsert({
    where: { email: "doctor2@medflow.local" },
    update: {},
    create: { email: "doctor2@medflow.local", fullName: "Dr. Tanvir Ahmed", role: Role.DOCTOR, branchId: utr.id, passwordHash },
  });

  const reception = await prisma.user.upsert({
    where: { email: "reception@medflow.local" },
    update: {},
    create: { email: "reception@medflow.local", fullName: "Sadia Islam (Reception)", role: Role.RECEPTIONIST, branchId: dhm.id, passwordHash },
  });

  const labTech = await prisma.user.upsert({
    where: { email: "labtech@medflow.local" },
    update: {},
    create: { email: "labtech@medflow.local", fullName: "Kamrul Hasan (Lab Tech)", role: Role.LAB_TECH, branchId: dhm.id, passwordHash },
  });

  const pathologist = await prisma.user.upsert({
    where: { email: "pathologist@medflow.local" },
    update: {},
    create: { email: "pathologist@medflow.local", fullName: "Dr. Farzana Karim (Pathologist)", role: Role.PATHOLOGIST, branchId: dhm.id, passwordHash },
  });

  const patient1User = await prisma.user.upsert({
    where: { email: "patient1@medflow.local" },
    update: {},
    create: { email: "patient1@medflow.local", fullName: "Arifur Rahman", role: Role.PATIENT, passwordHash },
  });

  // 3. Doctor Profiles
  const doc1 = await prisma.doctor.upsert({
    where: { userId: doctor1User.id },
    update: {},
    create: { userId: doctor1User.id, specialty: "Cardiology", consultationFee: 1200, avgConsultMins: 15 },
  });

  const doc2 = await prisma.doctor.upsert({
    where: { userId: doctor2User.id },
    update: {},
    create: { userId: doctor2User.id, specialty: "Internal Medicine", consultationFee: 800, avgConsultMins: 12 },
  });

  // 4. Global Patient Registry (fictional)
  const p1 = await prisma.patient.upsert({
    where: { mrn: "MED-2026-0001" },
    update: {},
    create: {
      mrn: "MED-2026-0001",
      userId: patient1User.id,
      phoneNormalized: "+8801700000001",
      fullName: "Arifur Rahman",
      gender: "Male",
      dob: new Date("1992-04-12"),
      registeredBranchId: dhm.id,
    },
  });

  const p2 = await prisma.patient.upsert({
    where: { mrn: "MED-2026-0002" },
    update: {},
    create: {
      mrn: "MED-2026-0002",
      phoneNormalized: "+8801700000002",
      fullName: "Meherun Nesa",
      gender: "Female",
      dob: new Date("1986-09-25"),
      registeredBranchId: dhm.id,
    },
  });

  const p3 = await prisma.patient.upsert({
    where: { mrn: "MED-2026-0003" },
    update: {},
    create: {
      mrn: "MED-2026-0003",
      phoneNormalized: "+8801700000003",
      fullName: "Mahmudul Haque",
      gender: "Male",
      dob: new Date("1978-01-19"),
      registeredBranchId: utr.id,
    },
  });

  // 5. Diagnostic Test Catalog
  const cbc = await prisma.diagnosticTest.upsert({
    where: { code: "CBC" },
    update: {},
    create: { code: "CBC", name: "Complete Blood Count", department: "Hematology", fee: 600, turnaroundHours: 6 },
  });

  const lipid = await prisma.diagnosticTest.upsert({
    where: { code: "LIPID" },
    update: {},
    create: { code: "LIPID", name: "Lipid Profile", department: "Biochemistry", fee: 1200, turnaroundHours: 12 },
  });

  await prisma.diagnosticTest.upsert({
    where: { code: "HBA1C" },
    update: {},
    create: { code: "HBA1C", name: "HbA1c (Glycated Hemoglobin)", department: "Biochemistry", fee: 950, turnaroundHours: 8 },
  });

  // 6. Doctor Sessions for Today
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const session1 =
    (await prisma.doctorSession.findFirst({ where: { doctorId: doc1.id, branchId: dhm.id, sessionDate: today } })) ??
    (await prisma.doctorSession.create({
      data: {
        doctorId: doc1.id,
        branchId: dhm.id,
        sessionDate: today,
        startTime: "09:00",
        endTime: "13:00",
        maxPatients: 10,
        currentToken: 1,
      },
    }));

  const session2 =
    (await prisma.doctorSession.findFirst({ where: { doctorId: doc2.id, branchId: utr.id, sessionDate: today } })) ??
    (await prisma.doctorSession.create({
      data: {
        doctorId: doc2.id,
        branchId: utr.id,
        sessionDate: today,
        startTime: "16:00",
        endTime: "20:00",
        maxPatients: 8,
        currentToken: 0,
      },
    }));

  // 7. Sample Appointments & Invoices (idempotent via idempotencyKey)
  const existingAppts = await prisma.appointment.count({ where: { sessionId: session1.id } });
  if (existingAppts === 0) {
    const a1 = await prisma.appointment.create({
      data: { sessionId: session1.id, patientId: p2.id, branchId: dhm.id, tokenNumber: 1, slotTime: "09:00", status: AppointmentStatus.IN_CONSULTATION, idempotencyKey: "seed-appt-1" },
    });
    const a2 = await prisma.appointment.create({
      data: { sessionId: session1.id, patientId: p3.id, branchId: dhm.id, tokenNumber: 2, slotTime: "09:15", status: AppointmentStatus.CHECKED_IN, idempotencyKey: "seed-appt-2" },
    });
    const a3 = await prisma.appointment.create({
      data: { sessionId: session1.id, patientId: p1.id, branchId: dhm.id, tokenNumber: 3, slotTime: "09:30", status: AppointmentStatus.CONFIRMED, idempotencyKey: "seed-appt-3" },
    });

    const inv1 = await prisma.invoice.create({
      data: { patientId: p2.id, branchId: dhm.id, referenceType: InvoiceRefType.APPOINTMENT, referenceId: a1.id, subtotal: 1200, discount: 0, totalDue: 1200, paidAmount: 1200, status: InvoiceStatus.PAID },
    });
    await prisma.payment.create({
      data: { invoiceId: inv1.id, amount: 1200, method: PaymentMethod.CASH, idempotencyKey: "seed-pay-1", recordedById: reception.id, note: "Full consultation fee" },
    });

    const inv2 = await prisma.invoice.create({
      data: { patientId: p3.id, branchId: dhm.id, referenceType: InvoiceRefType.APPOINTMENT, referenceId: a2.id, subtotal: 1200, discount: 200, totalDue: 1000, paidAmount: 500, status: InvoiceStatus.PARTIAL },
    });
    await prisma.payment.create({
      data: { invoiceId: inv2.id, amount: 500, method: PaymentMethod.MOBILE_BANKING, idempotencyKey: "seed-pay-2", recordedById: reception.id, note: "Partial deposit" },
    });

    await prisma.invoice.create({
      data: { patientId: p1.id, branchId: dhm.id, referenceType: InvoiceRefType.APPOINTMENT, referenceId: a3.id, subtotal: 1200, discount: 0, totalDue: 1200, paidAmount: 0, status: InvoiceStatus.UNPAID },
    });
  }

  // 8. Sample Lab Orders across workflow stages
  await prisma.labOrder.upsert({
    where: { sampleBarcode: "SMP-DHM-1001" },
    update: {},
    create: {
      patientId: p1.id,
      branchId: dhm.id,
      doctorId: doc1.id,
      testId: cbc.id,
      sampleBarcode: "SMP-DHM-1001",
      status: LabOrderStatus.APPROVED_PUBLISHED,
      collectedById: labTech.id,
      processedById: labTech.id,
      approvedById: pathologist.id,
      publishedAt: new Date(),
      resultPayload: {
        Hemoglobin: "14.2 g/dL (Ref: 13.0–17.0)",
        WBC: "7,100 /uL (Ref: 4,000–11,000)",
        Platelets: "265,000 /uL (Ref: 150,000–450,000)",
        Impression: "Normal complete blood count.",
      },
    },
  });

  await prisma.labOrder.upsert({
    where: { sampleBarcode: "SMP-DHM-1002" },
    update: {},
    create: {
      patientId: p2.id,
      branchId: dhm.id,
      doctorId: doc1.id,
      testId: lipid.id,
      sampleBarcode: "SMP-DHM-1002",
      status: LabOrderStatus.PENDING_REVIEW,
      collectedById: labTech.id,
      processedById: labTech.id,
      resultPayload: {
        TotalCholesterol: "218 mg/dL (Ref: <200)",
        HDL: "46 mg/dL (Ref: >40)",
        LDL: "142 mg/dL (Ref: <130)",
        Triglycerides: "150 mg/dL (Ref: <150)",
      },
    },
  });

  await prisma.labOrder.upsert({
    where: { sampleBarcode: "SMP-UTR-1003" },
    update: {},
    create: {
      patientId: p3.id,
      branchId: utr.id,
      doctorId: doc2.id,
      testId: cbc.id,
      sampleBarcode: "SMP-UTR-1003",
      status: LabOrderStatus.ORDERED,
    },
  });

  // 9. Welcome Notification + Initial Audit Entry
  const notifCount = await prisma.notification.count();
  if (notifCount === 0) {
    await prisma.notification.create({
      data: {
        recipientUserId: patient1User.id,
        patientId: p1.id,
        channel: NotificationChannel.IN_APP,
        eventType: "LAB_REPORT_PUBLISHED",
        payloadJson: { sampleBarcode: "SMP-DHM-1001", test: "Complete Blood Count", message: "Your CBC report is approved and ready to view." },
      },
    });
  }

  const auditCount = await prisma.auditLog.count();
  if (auditCount === 0) {
    await prisma.auditLog.create({
      data: {
        actorId: admin.id,
        actorRole: Role.ADMIN,
        entityType: "SYSTEM",
        entityId: "SEED",
        action: "INITIAL_SEED",
        reason: "Seeded demo branches, users, sessions, lab orders, and invoices.",
        afterJson: { branches: [dhm.code, utr.code], sessions: [session1.id, session2.id] },
      },
    });
  }

  console.log("Seed complete! All demo accounts use password: Demo@1234");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
