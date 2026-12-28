import { AppointmentStatus, SessionStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";

export interface PublicQueueSnapshot {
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

/**
 * Returns a strictly ZERO-PII waiting room snapshot for a doctor session.
 * Never includes patient names, phones, emails, MRNs, or diagnoses.
 */
export async function getPublicQueueSnapshot(
  sessionId: string
): Promise<PublicQueueSnapshot | null> {
  const session = await prisma.doctorSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      branchId: true,
      sessionDate: true,
      startTime: true,
      endTime: true,
      status: true,
      cancelReason: true,
      currentToken: true,
      maxPatients: true,
      branch: {
        select: {
          name: true,
        },
      },
      doctor: {
        select: {
          specialty: true,
          avgConsultMins: true,
          user: {
            select: {
              fullName: true,
            },
          },
        },
      },
      appointments: {
        where: {
          status: {
            in: [
              AppointmentStatus.CONFIRMED,
              AppointmentStatus.CHECKED_IN,
              AppointmentStatus.IN_CONSULTATION,
            ],
          },
        },
        select: {
          tokenNumber: true,
          status: true,
        },
        orderBy: {
          tokenNumber: "asc",
        },
      },
    },
  });

  if (!session) {
    return null;
  }

  let checkedInCount = 0;
  let waitingCount = 0;
  let nextCheckedIn: number | null = null;
  let nextConfirmed: number | null = null;

  for (const appt of session.appointments) {
    if (appt.status === AppointmentStatus.CHECKED_IN) {
      checkedInCount += 1;
      waitingCount += 1;
      if (nextCheckedIn === null) nextCheckedIn = appt.tokenNumber;
    } else if (appt.status === AppointmentStatus.CONFIRMED) {
      waitingCount += 1;
      if (nextConfirmed === null) nextConfirmed = appt.tokenNumber;
    }
  }

  const nextToken = nextCheckedIn ?? nextConfirmed;
  const activeTokensCount = session.appointments.length;
  const avgConsultMins = session.doctor.avgConsultMins;
  const isClosed =
    session.status === SessionStatus.CANCELLED || session.status === SessionStatus.COMPLETED;
  const estWaitMins = isClosed ? 0 : waitingCount * avgConsultMins;

  return {
    sessionId: session.id,
    branchId: session.branchId,
    branchName: session.branch.name,
    doctorName: session.doctor.user.fullName,
    specialty: session.doctor.specialty,
    sessionDate: session.sessionDate.toISOString().slice(0, 10),
    startTime: session.startTime,
    endTime: session.endTime,
    status: session.status,
    cancelReason: session.cancelReason,
    currentToken: session.currentToken,
    nextToken,
    waitingCount,
    checkedInCount,
    activeTokensCount,
    maxPatients: session.maxPatients,
    avgConsultMins,
    estWaitMins,
    updatedAt: new Date().toISOString(),
  };
}
