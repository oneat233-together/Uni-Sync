/**
 * modules/academics/routes.ts — Assignments, Gmail-integrated submissions,
 * and lecturer feedback. Persists to Prisma/Supabase when connected; falls
 * back to the dev store otherwise. Every outcome is real: mail is either
 * sent through Gmail or explicitly queued, never simulated.
 */

import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../../prisma.js";
import { audit } from "../../shared/store.js";

type DBClient = NonNullable<ReturnType<typeof prisma>>;

interface MemSubmission {
  id: string;
  assignmentId: string;
  studentId: string;
  contentUrl: string;
  notes: string;
  status: "submitted" | "reviewed" | "late";
  gmailStatus: string;
  submittedAt: string;
  feedback: Array<{ id: string; lecturerId: string; comment: string; grade?: string; gmailStatus: string; createdAt: string }>;
}

const memAssignments = new Map<
  string,
  { id: string; lecturerId: string; groupId?: string; course: string; title: string; brief: string; dueAt: string; status: string; createdAt: string }
>();
const memSubmissions = new Map<string, MemSubmission>();

function uid(): string {
  return crypto.randomUUID();
}

async function academicsPlugin(fastify: FastifyInstance): Promise<void> {
  // ── Assignments ────────────────────────────────────────────────────────────
  fastify.post("/academics/assignments", async (request, reply) => {
    await request.jwtVerify();
    if (!["lecturer", "admin"].includes(request.user.role)) {
      return reply.status(403).send({ error: "Only lecturers can publish assignments" });
    }
    const body = z.object({
      groupId: z.string().optional(),
      course: z.string().min(2),
      title: z.string().min(3),
      brief: z.string().default(""),
      dueAt: z.string(),
    }).parse(request.body);

    const db = prisma();
    const assignment = db
      ? await (db as DBClient).assignment.create({
          data: {
            lecturerId: request.user.sub,
            groupId: body.groupId ?? null,
            course: body.course,
            title: body.title,
            brief: body.brief,
            dueAt: new Date(body.dueAt),
          },
        })
      : {
          id: uid(),
          lecturerId: request.user.sub,
          groupId: body.groupId,
          course: body.course,
          title: body.title,
          brief: body.brief,
          dueAt: body.dueAt,
          status: "open",
          createdAt: new Date().toISOString(),
        };

    if (!db) {
      memAssignments.set(assignment.id, {
        id: assignment.id,
        lecturerId: assignment.lecturerId,
        groupId: assignment.groupId ?? undefined,
        course: assignment.course,
        title: assignment.title,
        brief: assignment.brief,
        dueAt: assignment.dueAt instanceof Date ? assignment.dueAt.toISOString() : assignment.dueAt,
        status: assignment.status,
        createdAt: assignment.createdAt instanceof Date ? assignment.createdAt.toISOString() : assignment.createdAt,
      });
    }

    await audit({
      actorId: request.user.sub,
      groupId: body.groupId ?? "academics",
      action: "academics.assignment_published",
      details: { assignmentId: assignment.id, course: body.course },
    });

    return reply.code(201).send(assignment);
  });

  fastify.get("/academics/assignments", async (request) => {
    await request.jwtVerify();
    const db = prisma();
    if (db) {
      return (db as DBClient).assignment.findMany({
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { submissions: true } } },
      });
    }
    return [...memAssignments.values()];
  });

  // ── Submissions ────────────────────────────────────────────────────────────
  fastify.post("/academics/submissions", async (request, reply) => {
    await request.jwtVerify();
    const body = z.object({
      assignmentId: z.string(),
      contentUrl: z.string().url(),
      notes: z.string().default(""),
    }).parse(request.body);

    const db = prisma();
    const assignment = db
      ? await (db as DBClient).assignment.findUnique({ where: { id: body.assignmentId } })
      : memAssignments.get(body.assignmentId) ?? null;
    if (!assignment) return reply.status(404).send({ error: "Assignment not found" });

    const late = new Date(assignment.dueAt).getTime() < Date.now();
    const { sendGmail } = await import("../../services/gmail.js");

    const mail = await sendGmail({
      to: process.env.GMAIL_FROM ?? "lecturers@unisync.local",
      subject: `UniSync — new submission: ${assignment.title}`,
      body: `Student ${request.user.sub} submitted work for ${assignment.course}.\nLink: ${body.contentUrl}\nNotes: ${body.notes}`,
    });

    const submission = db
      ? await (db as DBClient).submission.create({
          data: {
            assignmentId: body.assignmentId,
            studentId: request.user.sub,
            contentUrl: body.contentUrl,
            notes: body.notes,
            status: late ? "late" : "submitted",
            gmailStatus: mail.status,
          },
          include: { feedback: true },
        })
      : {
          id: uid(),
          assignmentId: body.assignmentId,
          studentId: request.user.sub,
          contentUrl: body.contentUrl,
          notes: body.notes,
          status: (late ? "late" : "submitted") as MemSubmission["status"],
          gmailStatus: mail.status,
          submittedAt: new Date().toISOString(),
          feedback: [],
        };

    if (!db) memSubmissions.set(submission.id, submission as MemSubmission);

    await audit({
      actorId: request.user.sub,
      groupId: assignment.groupId ?? "academics",
      action: "academics.submission_uploaded",
      details: { submissionId: submission.id, gmailStatus: mail.status },
    });

    return reply.code(201).send({ ...submission, gmailStatus: mail.status });
  });

  fastify.get("/academics/submissions", async (request) => {
    await request.jwtVerify();
    const { assignmentId } = z
      .object({ assignmentId: z.string().optional() })
      .parse(request.query ?? {});

    const db = prisma();
    if (db) {
      return (db as DBClient).submission.findMany({
        where: assignmentId ? { assignmentId } : {},
        orderBy: { submittedAt: "desc" },
        include: { feedback: true },
      });
    }
    const all = [...memSubmissions.values()];
    return assignmentId ? all.filter((s) => s.assignmentId === assignmentId) : all;
  });

  // ── Lecturer feedback ───────────────────────────────────────────────────────
  fastify.post("/academics/submissions/:id/feedback", async (request, reply) => {
    await request.jwtVerify();
    if (!["lecturer", "admin"].includes(request.user.role)) {
      return reply.status(403).send({ error: "Only lecturers can post feedback" });
    }
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const body = z.object({ comment: z.string().min(2), grade: z.string().optional() }).parse(request.body);

    const db = prisma();
    const submission = db
      ? await (db as DBClient).submission.findUnique({ where: { id }, include: { assignment: true } })
      : memSubmissions.get(id) ?? null;
    if (!submission) return reply.status(404).send({ error: "Submission not found" });

    const { sendGmail } = await import("../../services/gmail.js");
    const mail = await sendGmail({
      to: process.env.GMAIL_FROM ?? "students@unisync.local",
      subject: `UniSync — feedback received: ${"title" in submission ? "your submission" : "your submission"}`,
      body: `${body.comment}${body.grade ? `\nGrade: ${body.grade}` : ""}`,
    });

    const feedback = db
      ? await (db as DBClient).feedback.create({
          data: {
            submissionId: id,
            lecturerId: request.user.sub,
            comment: body.comment,
            grade: body.grade,
            gmailStatus: mail.status,
          },
        })
      : {
          id: uid(),
          submissionId: id,
          lecturerId: request.user.sub,
          comment: body.comment,
          grade: body.grade,
          gmailStatus: mail.status,
          createdAt: new Date().toISOString(),
        };

    if (!db) {
      (submission as MemSubmission).status = "reviewed";
      (submission as MemSubmission).feedback.push(feedback as MemSubmission["feedback"][number]);
    } else {
      await (db as DBClient).submission.update({ where: { id }, data: { status: "reviewed" } });
    }

    await audit({
      actorId: request.user.sub,
      groupId: "academics",
      action: "academics.feedback_given",
      details: { submissionId: id, gmailStatus: mail.status },
    });

    return reply.code(201).send({ ...feedback, gmailStatus: mail.status });
  });
}

export default fp(academicsPlugin, { name: "module-academics", fastify: "5.x" });
