import { NextResponse } from "next/server";

import { invalidateCurrentSession } from "@/lib/auth/session";

export async function GET(request: Request) {
  await invalidateCurrentSession();

  return NextResponse.redirect(new URL("/login", request.url));
}

export async function POST(request: Request) {
  return GET(request);
}
