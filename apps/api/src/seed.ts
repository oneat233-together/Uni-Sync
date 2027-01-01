/**
 * seed.ts — Demo data for the in-memory dev store.
 * Runs on boot when DATABASE_URL is absent and SEED_DEMO !== "off".
 * Gives the unison UI real rows: users, a group, treasury ledger,
 * radar history, and commute rides.
 */

import { getStore } from "./pg-store.js";
import type { UniSyncStore } from "./store.js";

export const DEMO = {
  studentPhone: "+233240000001",
  courseRepPhone: "+233240000002",
  groupCode: "ATU-CPS-A1B2C3",
};

export async function seedDemoData(): Promise<void> {
  if (process.env.DATABASE_URL) return; // real DB — seeds live in database/seed_registry.sql
  if (process.env.SEED_DEMO === "off") return;

  const s = getStore() as UniSyncStore;
  if ([...s.users.values()].length > 0) return; // already seeded

  const ama = s.createUser({
    studentId: "ATU/CS/2024/001",
    phone: DEMO.studentPhone,
    name: "Ama Kyei",
    role: "student",
  });
  const kwame = s.createUser({
    studentId: "ATU/CS/2024/002",
    phone: "+233240000003",
    name: "Kwame Asante",
    role: "student",
  });
  const rep = s.createUser({
    studentId: "ATU/CS/2024/009",
    phone: DEMO.courseRepPhone,
    name: "Nana Yeboah",
    role: "course_rep",
  });
  for (const u of [ama, kwame, rep]) u.verified = true;

  const group = s.createGroup({
    ownerId: ama.id,
    name: "CPS Final Year Project",
    institution: "Accra Technical University",
    faculty: "Applied Sciences & Health",
    department: "Computer Science",
    program: "HND Computer Science",
    topic: "AI-Based Attendance System",
    memberIds: [ama.id, kwame.id, rep.id],
    softwareIds: [
      { name: "Microsoft Word", executable: "" },
      { name: "VS Code", executable: "code" },
      { name: "Draw.io", executable: "" },
      { name: "MATLAB", executable: "matlab" },
    ],
  });
  group.activeHostId = kwame.id;
  group.code = DEMO.groupCode;

  const contrib = s.createContribution({
    groupId: group.id,
    title: "Binding & Materials",
    targetAmount: 250,
    perMemberAmount: 50,
    status: "open",
  });

  const pay = (userId: string, reference: string) =>
    s.createPayment({
      groupId: group.id,
      contributionId: contrib.id,
      userId,
      amount: 51,
      platformFee: 1,
      reference,
      idempotencyKey: `seed-${reference}`,
      status: "webhook_verified",
    });
  pay(ama.id, "UNI-SLIP-2025-0001");
  pay(kwame.id, "UNI-SLIP-2025-0002");

  s.createAlert({
    createdBy: rep.id,
    program: "HND Computer Science",
    level: "3",
    course: "CPS 301",
    eventType: "Quiz",
    dateTime: "Monday 14 July, 2:00pm",
    venue: "Lab A",
    action: "Bring matric card",
    sms: "[UniSync] CPS 301 Quiz: Monday 14 July, 2:00pm, Lab A. Bring matric card.",
    status: "sent",
  });
  s.createAlert({
    createdBy: rep.id,
    program: "HND Computer Science",
    level: "3",
    course: "ENG 220",
    eventType: "Lab Submission",
    dateTime: "Friday 18 July, 10:00am",
    venue: "Engineering Lab 2",
    action: "Submit circuit report",
    sms: "[UniSync] ENG 220 Lab Submission: Friday 18 July, 10:00am, Eng Lab 2.",
    status: "sent",
  });

  const ride = (corridor: string, destination: string, minsAhead: number, seats: number) =>
    s.createRide({
      ownerId: ama.id,
      corridor,
      destination,
      departureAt: new Date(Date.now() + minsAhead * 60_000).toISOString(),
      seats,
      status: "open",
    });
  ride("Circle", "Kwame Nkrumah Circle", 25, 2);
  ride("Kasoa", "Kasoa Market", 40, 1);
  ride("Madina", "Madina Station", 65, 3);

  console.log(`[UniSync] Demo data seeded — group ${group.code}`);
}

void seedDemoData();
