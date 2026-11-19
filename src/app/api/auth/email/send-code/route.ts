
import { NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import nodemailer from "nodemailer";
import { saveOtp } from "@/lib/auth/otp-store";

const OTP_EXPIRY_MINUTES = 10;

function generateOtp(): string {
  return randomInt(100000, 1000000).toString();
}

function getOtpEmailHtml(otp: string): string {
  return `
    <div style="font-family:Arial,sans-serif;background:#f7f7f7;padding:40px 20px;">
      <div style="max-width:480px;margin:0 auto;background:#ffffff;padding:32px;border-radius:16px;">
        <h2 style="margin:0 0 12px;color:#111111;">
          Verify your ScessaAI account
        </h2>

        <p style="color:#666666;font-size:15px;line-height:1.6;">
          Use the verification code below to continue signing in to ScessaAI.
        </p>

        <div style="margin:28px 0;padding:18px;background:#f5f5f5;border-radius:12px;text-align:center;">
          <span style="font-size:32px;font-weight:700;letter-spacing:8px;color:#111111;">
            ${otp}
          </span>
        </div>

        <p style="color:#888888;font-size:13px;line-height:1.5;">
          This code expires in ${OTP_EXPIRY_MINUTES} minutes.
        </p>

        <p style="color:#888888;font-size:13px;line-height:1.5;">
          If you did not request this code, you can safely ignore this email.
        </p>
      </div>
    </div>
  `;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = body?.email;

    if (!email || typeof email !== "string") {
      return NextResponse.json(
        {
          success: false,
          message: "Email is required.",
        },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return NextResponse.json(
        {
          success: false,
          message: "Please enter a valid email address.",
        },
        { status: 400 }
      );
    }

    const gmailUser = process.env.GMAIL_USER?.trim();
    const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");

    if (!gmailUser || !gmailAppPassword) {
      console.error("Gmail SMTP environment variables are missing.");

      return NextResponse.json(
        {
          success: false,
          message: "Email service is not configured.",
        },
        { status: 500 }
      );
    }

    const otp = generateOtp();

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: gmailUser,
        pass: gmailAppPassword,
      },
    });

    await transporter.sendMail({
      from: `"ScessaAI" <${gmailUser}>`,
      to: normalizedEmail,
      subject: "Your ScessaAI verification code",
      text: `Your ScessaAI verification code is ${otp}. This code expires in ${OTP_EXPIRY_MINUTES} minutes. Do not share this code.`,
      html: getOtpEmailHtml(otp),
    });

    const expiresAt = Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000;

    saveOtp(normalizedEmail, otp, expiresAt);

    console.log(`OTP sent successfully to ${normalizedEmail}`);

    return NextResponse.json({
      success: true,
      message: "Verification code sent successfully.",
    });
  } catch (error) {
    console.error("Send OTP API Error:", {
      name: error instanceof Error ? error.name : "UnknownError",
      message:
        error instanceof Error
          ? error.message
          : "Unknown error",
      code:
        typeof error === "object" && error !== null && "code" in error
          ? String(error.code)
          : null,
    });

    return NextResponse.json(
      {
        success: false,
        message: "Unable to send verification code.",
      },
      { status: 500 }
    );
  }
}
