const PROJECT_ID = "gwc-crm-cms";

function json(data, status = 200) {
    return Response.json(data, {
        status,
        headers: {
            "Cache-Control": "no-store"
        }
    });
}

function base64url(input) {
    const bytes = typeof input === "string"
        ? new TextEncoder().encode(input)
        : new Uint8Array(input);

    let binary = "";

    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }

    return btoa(binary)
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
}

async function getGoogleAccessToken(env) {
    const account = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT);

    const pem = account.private_key
        .replace(/-----BEGIN PRIVATE KEY-----/g, "")
        .replace(/-----END PRIVATE KEY-----/g, "")
        .replace(/\s/g, "");

    const binary = atob(pem);

    const keyBytes = Uint8Array.from(
        binary,
        character => character.charCodeAt(0)
    );

    const key = await crypto.subtle.importKey(
        "pkcs8",
        keyBytes,
        {
            name: "RSASSA-PKCS1-v1_5",
            hash: "SHA-256"
        },
        false,
        ["sign"]
    );

    const now = Math.floor(Date.now() / 1000);

    const header = {
        alg: "RS256",
        typ: "JWT"
    };

    const payload = {
        iss: account.client_email,
        scope: "https://www.googleapis.com/auth/datastore",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600
    };

    const unsigned =
        base64url(JSON.stringify(header)) + "." +
        base64url(JSON.stringify(payload));

    const signature = await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        key,
        new TextEncoder().encode(unsigned)
    );

    const assertion =
        unsigned + "." + base64url(signature);

    const response = await fetch(
        "https://oauth2.googleapis.com/token",
        {
            method: "POST",
            headers: {
                "Content-Type":
                    "application/x-www-form-urlencoded"
            },
            body: new URLSearchParams({
                grant_type:
                    "urn:ietf:params:oauth:grant-type:jwt-bearer",
                assertion
            })
        }
    );

    if (!response.ok) {
        throw new Error("Google authentication failed");
    }

    const result = await response.json();
    console.log("Turnstile verification result:", {
        success: result.success,
        errorCodes: result["error-codes"] || [],
        hostname: result.hostname || null
    });
    if (!result.success) {
    console.error("Turnstile verification failed:", {
        errorCodes: result["error-codes"] || [],
        hostname: result.hostname || null
    });
}
    return result.access_token;
}

async function verifyTurnstile(token, env) {
    if (!token || typeof token !== "string") {
        return false;
    }

    const response = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
            method: "POST",
            body: new URLSearchParams({
                secret: env.TURNSTILE_SECRET,
                response: token
            })
        }
    );

    if (!response.ok) return false;

    const result = await response.json();

    if (!result.success) {
        console.error("TURNSTILE ERROR:", {
            codes: result["error-codes"] || [],
            hostname: result.hostname || null
        });
    }

    return result.success === true;
}

function validateApplication(data) {
    if (!data || typeof data !== "object" ||
        Array.isArray(data)) {
        throw new Error("Invalid application");
    }

    const required = (field, maxLength) => {
        const value = data[field];

        if (typeof value !== "string") {
            throw new Error("Invalid " + field);
        }

        const cleaned = value.trim();

        if (!cleaned || cleaned.length > maxLength) {
            throw new Error("Invalid " + field);
        }

        return cleaned;
    };

    const optional = (field, maxLength) => {
        const value = data[field] ?? "";

        if (typeof value !== "string" ||
            value.length > maxLength) {
            throw new Error("Invalid " + field);
        }

        return value.trim();
    };

    const application = {
        name: required("name", 120),
        email: required("email", 254),
        phone: required("phone", 40),
        address: required("address", 255),
        neighborhood: optional("neighborhood", 120),
        notes: optional("notes", 2000)
    };

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        application.email
    )) {
        throw new Error("Invalid email address");
    }

    const services = [
        "driveway",
        "sidewalk",
        "walkway",
        "iceMelt"
    ];

    for (const service of services) {
        if (typeof data[service] !== "boolean") {
            throw new Error("Invalid service selection");
        }

        application[service] = data[service];
    }

    if (!services.some(service => application[service])) {
        throw new Error("Select at least one service");
    }

    const allowedSizes = [
        "1", "2", "3", "4", "5", "6",
        "6-plus", "unknown"
    ];

    if (application.driveway) {
        if (!allowedSizes.includes(data.drivewaySize)) {
            throw new Error("Select a driveway size");
        }

        application.drivewaySize = data.drivewaySize;
    } else {
        application.drivewaySize = "";
    }

    if (!["every-storm", "as-needed"].includes(
        data.frequency
    )) {
        throw new Error("Invalid service frequency");
    }

    application.frequency = data.frequency;

    return application;
}

// =============================================
// GRUNTWORKCO SNOW ROUTE PRICING
// =============================================

const SNOW_PRICING = {
    base: 35,

    driveway: {
        "1": 10,
        "2": 15,
        "3": 20,
        "4": 30,
        "5": 40
    },

    iceMelt: 15
};

function calculateSnowPrice(application) {

    let total = SNOW_PRICING.base;

    const breakdown = {
        standardPackage: SNOW_PRICING.base,
        driveway: 0,
        iceMelt: 0
    };

    let requiresManualQuote = false;

    // Driveway pricing
    if (application.driveway) {

        const size = String(application.drivewaySize);

        if (
            Object.prototype.hasOwnProperty.call(
                SNOW_PRICING.driveway,
                size
            )
        ) {
            breakdown.driveway =
                SNOW_PRICING.driveway[size];

            total += breakdown.driveway;

        } else {
            requiresManualQuote = true;
        }
    }

    // Ice melt pricing
    if (application.iceMelt) {

        breakdown.iceMelt = SNOW_PRICING.iceMelt;

        total += SNOW_PRICING.iceMelt;
    }

    return {
        estimatedPrice: requiresManualQuote ? null : total,
        breakdown,
        requiresManualQuote,
        pricingStatus: "pending_review"
    };
}


async function saveApplication(application, env) {
    const accessToken = await getGoogleAccessToken(env);
    const pricing = calculateSnowPrice(application);

    const applicationWithPricing = {
        ...application,

        estimatedPrice: pricing.estimatedPrice,

        requiresManualQuote: pricing.requiresManualQuote,

        pricingStatus: pricing.pricingStatus,

        pricingBreakdown: JSON.stringify(pricing.breakdown)
    };
    const fields = {};

    for (const [key, value] of Object.entries(applicationWithPricing)) {

        if (value === null) {
            fields[key] = { nullValue: null };

        } else if (typeof value === "boolean") {
            fields[key] = { booleanValue: value };

        } else if (typeof value === "number") {
            fields[key] = { integerValue: String(value) };

        } else {
            fields[key] = { stringValue: String(value) };
        }
    }

    fields.status = {
        stringValue: "pending"
    };

    fields.approvedPrice = {
        nullValue: null
    };

    fields.neighborhoodApproved = {
        booleanValue: false
    };
    
    fields.createdAt = {
        timestampValue: new Date().toISOString()
    };

    const response = await fetch(
        `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/snow_applications`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ fields })
        }
    );

    if (!response.ok) {
        const errorBody = await response.text();

        console.error("Firestore API error:", {
            status: response.status,
            body: errorBody.slice(0, 1500)
        });

        throw new Error("Firestore save failed");
    }

    return response.json();
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname !== "/api/snow-application") {
            return env.ASSETS.fetch(request);
        }

        if (request.method !== "POST") {
            return json({
                error: "Method not allowed"
            }, 405);
        }

        if (!request.headers.get("Content-Type")
            ?.toLowerCase()
            .startsWith("application/json")) {
            return json({
                error: "JSON required"
            }, 415);
        }

        // Limit the size of public submissions.
        const bodyText = await request.text();

        if (bodyText.length > 12000) {
            return json({
                error: "Application too large"
            }, 413);
        }

        let data;

        try {
            data = JSON.parse(bodyText);
        } catch {
            return json({
                error: "Invalid JSON"
            }, 400);
        }

        try {
            const verified = await verifyTurnstile(
                data.turnstileToken,
                env
            );

            if (!verified) {
                return json({
                    error: "Verification failed. Please retry."
                }, 403);
            }

            const application = validateApplication(data);

            await saveApplication(application, env);

            return json({
                success: true,
                message: "Application received!"
            }, 201);

        } catch (error) {
            if (error.message.startsWith("Invalid") ||
                error.message.startsWith("Select")) {
                return json({
                    error: error.message
                }, 400);
            }

            console.error("Application processing failed:", {
                name: error.name,
                message: error.message,
                stack: error.stack
            });

            return json({
                error: "Unable to submit application right now."
            }, 500);
        }
    }
};