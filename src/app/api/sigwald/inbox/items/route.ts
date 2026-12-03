import { NextRequest } from "next/server";

import { receiveWithToken } from "@/modules/inbox/routes";

export async function POST(request: NextRequest) {
  return receiveWithToken(request);
}
