import { NextRequest } from "next/server";

import {
  deleteReminderSettings,
  getReminderSettings,
  putReminderSettings,
} from "@/modules/reminders/routes";

export async function GET(request: NextRequest) {
  return getReminderSettings(request);
}

export async function PUT(request: NextRequest) {
  return putReminderSettings(request);
}

export async function DELETE(request: NextRequest) {
  return deleteReminderSettings(request);
}
