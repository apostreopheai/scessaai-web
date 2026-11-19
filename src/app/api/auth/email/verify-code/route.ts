import { NextResponse } from "next/server";
import { deleteOtp, getOtp } from "@/lib/auth/otp-store";
import { adminAuth } from "@/lib/firebase-admin";

export async function POST(request: Request) {
  try {
    const body = await request.json();

    const email = body?.email;
    const code = body?.code;

    if (!email || typeof email !== "string") {
      return NextResponse.json(
        {
          success: false,
          message: "Email is required.",
        },
        { status: 400 }
      );
    }

    if (!code || typeof code !== "string") {
      return NextResponse.json(
        {
          success: false,
          message: "Verification code is required.",
        },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = code.trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return NextResponse.json(
        {
          success: false,
          message: "Please enter a valid email address.",
        },
        { status: 400 }
      );
    }

    if (!/^\d{6}$/.test(normalizedCode)) {
      return NextResponse.json(
        {
          success: false,
          message: "Verification code must be 6 digits.",
        },
        { status: 400 }
      );
    }

    const storedOtp = getOtp(normalizedEmail);

    if (!storedOtp) {
      return NextResponse.json(
        {
          success: false,
          message:
            "No active verification code found. Please request a new code.",
        },
        { status: 400 }
      );
    }

    if (Date.now() > storedOtp.expiresAt) {
      deleteOtp(normalizedEmail);

      return NextResponse.json(
        {
          success: false,
          message:
            "Verification code has expired. Please request a new code.",
        },
        { status: 400 }
      );
    }

    if (storedOtp.otp !== normalizedCode) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid verification code.",
        },
        { status: 400 }
      );
    }

    // OTP is correct, so consume it before creating
    // the Firebase authentication token.
    deleteOtp(normalizedEmail);

    let firebaseUser;

    try {
      firebaseUser = await adminAuth.getUserByEmail(normalizedEmail);
    } catch (error: unknown) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "auth/user-not-found"
      ) {
        firebaseUser = await adminAuth.createUser({
          email: normalizedEmail,
          emailVerified: true,
        });
      } else {
        throw error;
      }
    }

    const customToken = await adminAuth.createCustomToken(
      firebaseUser.uid
    );

    return NextResponse.json({
      success: true,
      message: "Verification successful.",
      token: customToken,
      user: {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
      },
    });
  } catch (error) {
    console.error("Verify OTP API Error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to complete authentication.",
      },
      { status: 500 }
    );
  }
}