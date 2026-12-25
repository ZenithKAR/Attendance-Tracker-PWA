import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { z } from "npm:zod@3.24.2";

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
]);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const timeHHMM = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/);
const llmOutputSchema = z.object({
  subjects: z
    .array(
      z.object({
        name: z.string().trim().min(1),
        code: z.string().trim().min(1),
      }),
    )
    .min(1),
  slots: z
    .array(
      z
        .object({
          day_of_week: z.number().int().min(0).max(6),
          subject_code: z.string().trim().min(1),
          start_time: timeHHMM,
          end_time: timeHHMM,
        })
        .refine((s) => s.start_time < s.end_time, {
          message: "start_time must be before end_time",
        }),
    )
    .min(1),
});

// In-memory fallback limiter in case parse_rate_limits table is unavailable.
const memoryLimiter = new Map<string, number[]>();

function checkMemoryRateLimit(userId: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (memoryLimiter.get(userId) ?? []).filter((t) => t > cutoff);
  if (recent.length >= RATE_LIMIT_MAX) {
    memoryLimiter.set(userId, recent);
    return false;
  }
  recent.push(now);
  memoryLimiter.set(userId, recent);
  return true;
}

async function checkRateLimit(
  adminClient: ReturnType<typeof createClient> | null,
  userId: string,
): Promise<boolean> {
  if (!adminClient) return checkMemoryRateLimit(userId);
  try {
    const cutoffIso = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();
    const { count, error } = await adminClient
      .from("parse_rate_limits")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gt("created_at", cutoffIso);

    if (error) return checkMemoryRateLimit(userId);
    if ((count ?? 0) >= RATE_LIMIT_MAX) return false;

    await adminClient.from("parse_rate_limits").insert({ user_id: userId });
    return true;
  } catch {
    return checkMemoryRateLimit(userId);
  }
}

function estimateBase64Bytes(b64: string): number {
  const len = b64.length;
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((len * 3) / 4) - padding;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const geminiApiKey = Deno.env.get("GEMINI_API_KEY");
  const geminiModel = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";

  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse({ error: "Server Supabase configuration missing." }, 500);
  }
  if (!geminiApiKey) {
    return jsonResponse({ error: "GEMINI_API_KEY is not configured." }, 500);
  }

  // 1. Verify JWT
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return jsonResponse({ error: "Missing or invalid Authorization header." }, 401);
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !userData.user) {
    return jsonResponse({ error: "Unauthorized: invalid JWT." }, 401);
  }
  const userId = userData.user.id;

  // 2. Per-user rate limiting (10 requests/hour)
  const adminClient = serviceRoleKey
    ? createClient(supabaseUrl, serviceRoleKey)
    : null;
  const allowed = await checkRateLimit(adminClient, userId);
  if (!allowed) {
    return jsonResponse(
      { error: "Rate limit exceeded (max 10 timetable parses per hour). Try again later." },
      429,
    );
  }

  // 3. Parse request payload & enforce 10 MB limit
  let mimeType = "";
  let dataBase64 = "";

  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return jsonResponse({ error: "Missing file field in multipart request." }, 400);
    }
    if (file.size <= 0 || file.size > MAX_BYTES) {
      return jsonResponse({ error: "File must be between 1 byte and 10 MB." }, 400);
    }
    mimeType = file.type;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    dataBase64 = btoa(binary);
  } else {
    let body: { mimeType?: string; dataBase64?: string };
    try {
      body = (await req.json()) as { mimeType?: string; dataBase64?: string };
    } catch {
      return jsonResponse({ error: "Invalid JSON body." }, 400);
    }
    mimeType = String(body.mimeType || "").trim();
    dataBase64 = String(body.dataBase64 || "").trim();
    if (!dataBase64) {
      return jsonResponse({ error: "Missing dataBase64 payload." }, 400);
    }
    const byteSize = estimateBase64Bytes(dataBase64);
    if (byteSize <= 0 || byteSize > MAX_BYTES) {
      return jsonResponse({ error: "File exceeds the 10 MB limit." }, 400);
    }
  }

  if (mimeType === "image/jpg") mimeType = "image/jpeg";
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return jsonResponse(
      { error: `Unsupported mime type "${mimeType}". Use PDF, PNG, or JPEG.` },
      400,
    );
  }

  // 4. Call Gemini with strict JSON responseSchema
  const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    geminiModel,
  )}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;

  const prompt = [
    "Extract the college weekly class timetable from the attached document/image.",
    "Rules:",
    "- day_of_week MUST be an integer 0..6 where 0=Sunday, 1=Monday, ..., 6=Saturday.",
    "- Times MUST be 24-hour HH:mm strings (e.g. '09:00', '14:30').",
    "- A merged multi-period lab/practical block is ONE slot spanning from the start of the first period to the end of the last period.",
    "- Skip free periods, breaks, lunch, and empty cells.",
    "- Never invent subjects, codes, or classes that are not present in the document.",
    "- Every slot.subject_code must match one of the subjects[].code values.",
  ].join("\n");

  const geminiRes = await fetch(geminiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType,
                data: dataBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            subjects: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  name: { type: "STRING" },
                  code: { type: "STRING" },
                },
                required: ["name", "code"],
              },
            },
            slots: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  day_of_week: { type: "INTEGER" },
                  subject_code: { type: "STRING" },
                  start_time: { type: "STRING" },
                  end_time: { type: "STRING" },
                },
                required: ["day_of_week", "subject_code", "start_time", "end_time"],
              },
            },
          },
          required: ["subjects", "slots"],
        },
      },
    }),
  });

  if (!geminiRes.ok) {
    const errText = await geminiRes.text();
    return jsonResponse(
      { error: `Gemini API failed (${geminiRes.status}): ${errText.slice(0, 300)}` },
      502,
    );
  }

  const geminiData = (await geminiRes.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    return jsonResponse({ error: "Gemini returned an empty response." }, 502);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return jsonResponse({ error: "Gemini returned malformed JSON." }, 502);
  }

  // 5. Re-validate with Zod on the server
  const validated = llmOutputSchema.safeParse(parsedJson);
  if (!validated.success) {
    return jsonResponse(
      {
        error: "AI output failed schema validation.",
        details: validated.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      },
      422,
    );
  }

  return jsonResponse(validated.data, 200);
});
