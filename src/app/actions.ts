"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";

import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { MARKET_ID, MARKET_ORIGIN, marketplace } from "@/lib/marketplace";
import type { Database } from "@/lib/database.types";

type ListingCondition = Database["public"]["Enums"]["listing_condition"];
type ListingStatus = Database["public"]["Enums"]["listing_status"];

const validConditions = new Set<ListingCondition>([
  "new",
  "like_new",
  "good",
  "fair",
  "worn"
]);

export type ListingActionState = {
  ok: boolean;
  message: string;
};

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function isRateLimitError(message: string) {
  return message.toLowerCase().includes("rate limit");
}

function optionalString(value: FormDataEntryValue | null) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length > 0 ? text : null;
}

async function uploadListingPhoto(
  market: Awaited<ReturnType<typeof marketplace>>,
  userId: string,
  value: FormDataEntryValue | null,
  kind: "covers" | "avatars" = "covers"
) {
  if (!(value instanceof File) || value.size === 0) {
    return { url: null, error: null };
  }

  const formats: Record<string,string> = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif","image/avif":"avif"};
  const extension = formats[value.type];
  if (!extension) return { url: null, error: "Upload a JPG, PNG, WebP, GIF, or AVIF image." };
  if (value.size > 5 * 1024 * 1024) return { url: null, error: "Photos must be 5 MB or smaller." };
  const marketId = MARKET_ID;
  if (!marketId) return {url:null,error:"Marketplace photos are not configured."};
  const path = `${marketId}/${userId}/${kind}/${randomUUID()}.${extension}`;
  const bucket = "astra-market-media";
  let uploadResult;

  try {
    if (!(await market.leaseUpload(path))?.permitted) return {url:null,error:"Photo upload could not start."};
    uploadResult = await market.supabase.storage.from(bucket).upload(path, value, {
      cacheControl: "31536000",
      upsert: false
    });
  } catch (error) {
    return { url: null, error: getErrorMessage(error) };
  }

  const { error } = uploadResult;

  if (error) {
    return { url: null, error: error.message };
  }

  return { url: `/api/marketplace/image/${path}`, error: null };
}

export async function createListing(
  _previousState: ListingActionState,
  formData: FormData
): Promise<ListingActionState> {
  if (!hasSupabaseEnv()) {
    return {
      ok: false,
      message: "Add Supabase environment variables before creating listings."
    };
  }

  const title = optionalString(formData.get("title"));
  const rawPrice = optionalString(formData.get("price"));
  const condition = optionalString(formData.get("condition")) as ListingCondition | null;

  if (!title || !rawPrice || !condition) {
    return { ok: false, message: "Fill in title, price, and condition." };
  }

  const price = Number.parseFloat(rawPrice);

  if (!Number.isFinite(price) || price < 0) {
    return { ok: false, message: "Enter a valid price." };
  }

  if (!validConditions.has(condition)) {
    return { ok: false, message: "Choose a valid book condition." };
  }

  try {
    const market = await marketplace();
    const { user } = market;

    if (!user?.email) {
      return { ok: false, message: "Sign in before creating a listing." };
    }

    const profile = await market.profile();

    const uploadedPhoto = await uploadListingPhoto(market, user.id, formData.get("photo"));

    if (uploadedPhoto.error) {
      return { ok: false, message: uploadedPhoto.error };
    }

    await market.saveListing({
      title,
      author: optionalString(formData.get("author")),
      isbn: optionalString(formData.get("isbn")),
      course_code: optionalString(formData.get("courseCode"))?.toUpperCase() ?? null,
      location_id: optionalString(formData.get("locationId")) ?? optionalString(formData.get("campusId")),
      price_cents: Math.round(price * 100),
      condition,
      description: optionalString(formData.get("description")),
      image_url: uploadedPhoto.url
    }, undefined, profile?.display_name ?? user.email.split("@")[0]);

    revalidatePath("/");
    revalidatePath("/account/listings");
    return { ok: true, message: "Listing posted. It is live on the marketplace." };
  } catch (error) {
    return {
      ok: false,
      message: `Could not post listing: ${getErrorMessage(error)}`
    };
  }
}

export async function signIn(_previousState: ListingActionState, formData: FormData) {
  const email = optionalString(formData.get("email"));
  const password = optionalString(formData.get("password"));

  if (!email || !password) {
    return { ok: false, message: "Enter your email and password." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return {
      ok: false,
      message: isRateLimitError(error.message)
        ? "Email sending is temporarily rate limited. Wait a few minutes and try again."
        : error.message
    };
  }

  redirect("/account/listings");
}

export async function signUp(_previousState: ListingActionState, formData: FormData) {
  const email = optionalString(formData.get("email"));
  const password = optionalString(formData.get("password"));
  const confirmPassword = optionalString(formData.get("confirmPassword"));
  const firstName = optionalString(formData.get("firstName"));
  const lastName = optionalString(formData.get("lastName"));

  if (!firstName || !lastName || !email || !password || !confirmPassword) {
    return { ok: false, message: "Enter your first name, last name, email, password, and confirmed password." };
  }

  if (password !== confirmPassword) {
    return { ok: false, message: "Passwords do not match." };
  }

  const market = await marketplace();
  const { supabase } = market;
  if (market.user) return { ok: false, message: "Sign out before creating another account." };
  let token;
  try { token = (await market.issueEnrollment(email))?.token; }
  catch { return { ok: false, message: "Could not start signup. Try again shortly." }; }
  if (!token) return { ok: false, message: "Check the email address or try again in a minute." };
  const configuredOrigin = MARKET_ORIGIN;
  if (!configuredOrigin) return { ok: false, message: "Signup is not configured." };
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${configuredOrigin}/auth/callback?next=/account/listings`,
      data: {
        astra_market_enrollment: token,
        first_name: firstName,
        last_name: lastName,
        display_name: `${firstName} ${lastName}`
      }
    }
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  return { ok: true, message: "Account created. Check your email to confirm your account before signing in." };
}

export async function requestPasswordReset(_previousState: ListingActionState, formData: FormData) {
  const email = optionalString(formData.get("email"));

  if (!email) {
    return { ok: false, message: "Enter your email address." };
  }

  const origin = MARKET_ORIGIN;
  if (!origin) return { ok: false, message: "Password recovery is not configured." };
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=/auth/update-password`
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  return { ok: true, message: "Password reset email sent. Check your inbox for the reset link." };
}

export async function updatePassword(_previousState: ListingActionState, formData: FormData) {
  const password = optionalString(formData.get("password"));

  if (!password || password.length < 6) {
    return { ok: false, message: "Enter a new password with at least 6 characters." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    return { ok: false, message: error.message };
  }

  return { ok: true, message: "Password updated. You can use your new password now." };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

export async function updateProfile(_previousState: ListingActionState, formData: FormData) {
  const market = await marketplace();
  const { user } = market;

  if (!user) {
    redirect("/auth");
  }

  const uploadedAvatar = await uploadListingPhoto(
    market,
    user.id,
    formData.get("avatar"),
    "avatars"
  );

  if (uploadedAvatar.error) {
    return { ok: false, message: uploadedAvatar.error };
  }

  const firstName = optionalString(formData.get("firstName"));
  const lastName = optionalString(formData.get("lastName"));

  if (!firstName || !lastName) {
    return { ok: false, message: "First and last name are required." };
  }

  try {
    await market.saveProfile({
      first_name: firstName, last_name: lastName, display_name: `${firstName} ${lastName}`,
      location_id: optionalString(formData.get("locationId")) ?? optionalString(formData.get("campusId")),
      phone: optionalString(formData.get("phone")), bio: optionalString(formData.get("bio")), avatar_url: uploadedAvatar.url
    });
  } catch (error) { return { ok: false, message: getErrorMessage(error) }; }

  revalidatePath("/account/profile");
  revalidatePath("/");
  return { ok: true, message: "Profile updated." };
}

export async function updateListing(_previousState: ListingActionState, formData: FormData) {
  const id = optionalString(formData.get("id"));
  const title = optionalString(formData.get("title"));
  const rawPrice = optionalString(formData.get("price"));
  const condition = optionalString(formData.get("condition")) as ListingCondition | null;
  const status = optionalString(formData.get("status")) as ListingStatus | null;

  if (!id || !title || !rawPrice || !condition || !status) {
    return { ok: false, message: "Fill in title, price, condition, and status." };
  }

  const price = Number.parseFloat(rawPrice);

  if (!Number.isFinite(price) || price < 0) {
    return { ok: false, message: "Enter a valid price." };
  }

  if (!validConditions.has(condition)) {
    return { ok: false, message: "Choose a valid book condition." };
  }

  const market = await marketplace();
  const { user } = market;

  if (!user) {
    redirect("/auth");
  }

  const uploadedPhoto = await uploadListingPhoto(market, user.id, formData.get("photo"));

  if (uploadedPhoto.error) {
    return { ok: false, message: uploadedPhoto.error };
  }

  try {
    await market.saveListing({
      title,
      author: optionalString(formData.get("author")),
      isbn: optionalString(formData.get("isbn")),
      course_code: optionalString(formData.get("courseCode"))?.toUpperCase() ?? null,
      location_id: optionalString(formData.get("locationId")) ?? optionalString(formData.get("campusId")),
      price_cents: Math.round(price * 100),
      condition,
      status,
      description: optionalString(formData.get("description")),
      image_url: uploadedPhoto.url
    }, id);
  } catch (error) { return { ok: false, message: getErrorMessage(error) }; }

  revalidatePath("/");
  revalidatePath(`/listings/${id}`);
  revalidatePath(`/listings/${id}/edit`);
  revalidatePath("/account/listings");
  return { ok: true, message: "Listing updated." };
}

export async function startConversation(formData: FormData) {
  const itemId = optionalString(formData.get("itemId"));

  if (!itemId) {
    redirect("/");
  }

  const market = await marketplace();
  const { user } = market;

  if (!user) {
    redirect("/auth");
  }

  const conversation = await market.startThread(itemId);
  if (!conversation) redirect(`/listings/${itemId}`);

  redirect(`/messages/${conversation.id}`);
}

export async function sendMessage(_previousState: ListingActionState, formData: FormData) {
  const conversationId = optionalString(formData.get("conversationId"));
  const body = optionalString(formData.get("body"));

  if (!conversationId || !body) {
    return { ok: false, message: "Write a message before sending." };
  }

  const market = await marketplace();
  const { user } = market;

  if (!user) {
    redirect("/auth");
  }

  if (body.length > 2000) return { ok: false, message: "Messages must be 2,000 characters or fewer." };
  try {
    const message = await market.sendMessage(conversationId, body);
    if (!message) return { ok: false, message: "Conversation not available." };
    return { ok: true, message: "", sent: message };
  } catch {
    return { ok: false, message: "Message could not be sent." };
  }

}

export async function deleteListing(formData: FormData) {
  const id = optionalString(formData.get("id"));

  if (!id) {
    redirect("/account/listings");
  }

  const market = await marketplace();
  const { user } = market;

  if (!user) {
    redirect("/auth");
  }

  const rows = await market.deleteListing(id);
  const ref = rows[0]?.image_url;
  const prefix = `/api/marketplace/image/${MARKET_ID}/${user.id}/covers/`;
  if (ref?.startsWith(prefix) && /^[0-9a-f-]{36}\.(jpg|png|webp|gif|avif)$/.test(ref.slice(prefix.length))) {
    // Object remains inaccessible to others once the listing is removed, even if
    // Storage is briefly unavailable. Never use a caller-supplied image path.
    await market.supabase.storage.from("astra-market-media")
      .remove([ref.slice("/api/marketplace/image/".length)]).catch(() => {});
  }

  revalidatePath("/");
  revalidatePath("/account/listings");
  redirect("/account/listings");
}
