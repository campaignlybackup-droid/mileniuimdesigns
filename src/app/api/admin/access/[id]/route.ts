import { NextRequest, NextResponse } from "next/server";
import { requireStaffSession } from "@/lib/auth/actor";
import { isAppError } from "@/lib/errors";
import { revokeStaffAccess, updateStaffAccess } from "@/lib/admin/access";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const actor = await requireStaffSession();
    const { id } = await context.params;
    const body = (await request.json()) as {
      roleKey?: string;
      isActive?: boolean;
      firstName?: string;
      lastName?: string;
      password?: string;
      generatePassword?: boolean;
    };

    const result = await updateStaffAccess(actor, id, body);
    return NextResponse.json({
      success: true,
      user: result.user,
      ...(result.generatedPassword ? { generatedPassword: result.generatedPassword } : {}),
    });
  } catch (error: unknown) {
    if (isAppError(error)) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.httpStatus },
      );
    }
    const msg = error instanceof Error ? error.message : "Failed to update staff access.";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const actor = await requireStaffSession();
    const { id } = await context.params;
    await revokeStaffAccess(actor, id);
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    if (isAppError(error)) {
      return NextResponse.json(
        { success: false, error: error.message, code: error.code },
        { status: error.httpStatus },
      );
    }
    const msg = error instanceof Error ? error.message : "Failed to revoke staff access.";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
