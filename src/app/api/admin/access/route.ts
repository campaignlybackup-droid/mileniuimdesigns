import { NextRequest, NextResponse } from "next/server";
import { requireStaffSession } from "@/lib/auth/actor";
import { isAppError } from "@/lib/errors";
import { createStaffAccess, listStaffAccess } from "@/lib/admin/access";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  try {
    const actor = await requireStaffSession();
    const data = await listStaffAccess(actor);
    return NextResponse.json({
      success: true,
      ...data,
      currentUserId: actor.userId,
      currentUserRoles: actor.roles,
    });
  } catch (error: unknown) {
    if (isAppError(error)) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.httpStatus },
      );
    }
    const msg = error instanceof Error ? error.message : "Failed to load staff access list.";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const actor = await requireStaffSession();
    const body = (await request.json()) as {
      email?: string;
      roleKey?: string;
      firstName?: string;
      lastName?: string;
      password?: string;
    };

    const result = await createStaffAccess(actor, {
      email: body.email ?? "",
      roleKey: body.roleKey ?? "admin",
      firstName: body.firstName,
      lastName: body.lastName,
      password: body.password,
    });

    return NextResponse.json(
      {
        success: true,
        user: result.user,
        generatedPassword: result.generatedPassword,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    if (isAppError(error)) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.httpStatus },
      );
    }
    const msg = error instanceof Error ? error.message : "Failed to grant staff access.";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
