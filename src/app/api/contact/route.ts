import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma-client";
import { contactMessageSchema } from "@/lib/validations/contact";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
import { sendContactNotification } from "@/lib/aws/ses";
import { withErrorHandler, ApiError, ErrorCodes } from "@/lib/errors";

/** Notification emails per day from all visitors together. Every message is still saved. */
const DAILY_EMAIL_LIMIT = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

export const POST = withErrorHandler(async (request: NextRequest) => {
  const body = await request.json();

  // 1. Honeypot check — silently succeed to fool bots
  if (body.honeypot && body.honeypot.length > 0) {
    return Response.json(
      { data: { message: "Your message has been sent successfully." } },
      { status: 200 }
    );
  }

  // 2. Rate limiting — 5 requests per 15 minutes per IP
  const ip = getClientIp(request);
  const result = await rateLimit(`contact:${ip}`, 5, 15 * 60 * 1000);
  if (!result.success) {
    throw new ApiError(
      "Too many messages sent. Please try again in a few minutes.",
      429,
      ErrorCodes.RATE_LIMIT_EXCEEDED
    );
  }

  // 3. Zod validation
  const parsed = contactMessageSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      "Validation failed",
      400,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.flatten().fieldErrors
    );
  }

  const { name, email, subject, message } = parsed.data;

  // 4. Save to database
  const contactMessage = await prisma.contactMessage.create({
    data: {
      name,
      email,
      subject: subject || "",
      message,
    },
  });

  // 5. Send email notification (fire-and-forget — do not fail the request if email fails)
  const mailBudget = await rateLimit("contact-email:all", DAILY_EMAIL_LIMIT, DAY_MS);
  if (mailBudget.success) {
    sendContactNotification({
      name,
      email,
      subject: subject || "",
      message,
      messageId: contactMessage.id,
    }).catch((error) => {
      console.error("Failed to send contact notification email:", error);
    });
  } else {
    console.error("Contact email not sent: daily limit reached. The message is in the admin.");
  }

  // 6. Return success
  return Response.json(
    { data: { message: "Your message has been sent successfully." } },
    { status: 200 }
  );
});
