import { NextRequest } from "next/server";

import { testReminder } from "@/modules/reminders/routes";

export async function POST(request: NextRequest) {
  return testReminder(request);
}
