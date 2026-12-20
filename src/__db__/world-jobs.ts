/**
 * Enough for every module job to have work: a term with a class that meets
 * this week, and a job with a pay period and shifts.
 */
import { prisma } from "@/lib/prisma";

export async function seedForJobs(userId: string): Promise<void> {
  const term = await prisma.schoolTerm.create({
    data: {
      userId,
      code: "202730",
      name: "Spring 2027",
      startsOn: "2026-12-01",
      endsOn: "2027-01-31",
    },
  });
  await prisma.classSection.create({
    data: {
      termId: term.id,
      crn: "30372",
      subject: "ECON",
      number: "1116",
      title: "Principles of Microeconomics",
      meetings: { create: [{ days: [1, 3], startTime: "10:30", endTime: "11:35" }] },
    },
  });
  const job = await prisma.job.create({
    data: {
      userId,
      name: "Library desk",
      payPeriodDays: 14,
      payPeriodStart: new Date("2026-11-29T00:00:00Z"),
    },
  });
  for (const day of ["2026-12-08", "2026-12-10", "2026-12-16"]) {
    await prisma.shift.create({
      data: {
        jobId: job.id,
        title: "Desk",
        start: new Date(`${day}T14:00:00Z`),
        end: new Date(`${day}T18:00:00Z`),
      },
    });
  }
}
