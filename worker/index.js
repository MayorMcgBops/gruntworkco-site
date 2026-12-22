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

// Round 11: customer approval endpoints. Links are bearer credentials.
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
function docValue(v) {
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return v.booleanValue;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(docValue);
    if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k,x])=>[k,docValue(x)]));
    return null;
}
function firestoreFields(data) {
    const out = {};
    for (const [k,v] of Object.entries(data)) {
        if (typeof v === 'string') out[k] = {stringValue:v};
        else if (typeof v === 'boolean') out[k] = {booleanValue:v};
        else if (Number.isInteger(v)) out[k] = {integerValue:String(v)};
        else if (typeof v === 'number') out[k] = {doubleValue:v};
        else if (Array.isArray(v)) out[k] = {arrayValue:{values:v.map(x=>({mapValue:{fields:firestoreFields(x)}}))}};
    }
    return out;
}
function unpack(doc) { return Object.fromEntries(Object.entries(doc.fields || {}).map(([k,v])=>[k,docValue(v)])); }
function approvalAuth(accessToken) { return {Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'}; }
async function readFirestore(path, accessToken) {
    const res = await fetch(`${FS_BASE}/${path}`, {headers:approvalAuth(accessToken),cache:'no-store'});
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Firestore read ${res.status}`);
    return res.json();
}
async function hashApprovalToken(token) {
    const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
    return [...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
function validApprovalInput(jobId,token) {
    return /^[A-Za-z0-9_-]{1,180}$/.test(jobId) && /^[A-Za-z0-9_-]{40,100}$/.test(token);
}
function escapeApprovalHtml(v) { return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
async function getApproval(jobId,token,accessToken) {
    if (!validApprovalInput(jobId,token)) return null;
    const hash = await hashApprovalToken(token);
    const path = `jobs/${encodeURIComponent(jobId)}/approvalLinks/${hash}`;
    const raw = await readFirestore(path,accessToken);
    if (!raw) return null;
    const data = unpack(raw);
    if (data.jobId !== jobId || !['scope','change'].includes(data.kind)) return null;
    return {raw,data,path};
}
function approvalPage(item,jobId) {
    const {data} = item;
    const pending = data.status === 'pending' && Date.now() < Date.parse(data.expiresAt);
    const title = data.kind === 'scope' ? 'Job scope approval' : 'Additional work approval';
    const rows = data.kind === 'scope' ? (Array.isArray(data.tasks) ? data.tasks.map(t=>`<li>${escapeApprovalHtml(t.title || '')}${t.description ? ': '+escapeApprovalHtml(t.description) : ''}</li>`).join('') : '') : `<p>${escapeApprovalHtml(data.description || '')}</p>`;
    const dollars = (Number(data.priceCents)/100).toFixed(2);
    const controls = pending ? `<button id="yes">Approve</button><button id="no" class="secondary">Decline</button>` : `<p>This request is ${escapeApprovalHtml(data.status === 'pending' ? 'expired' : data.status)}.</p>`;
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${title} | GruntWorkCo</title><style>body{font-family:system-ui;background:#eff5f0;color:#173b29;margin:0;padding:24px}.box{max-width:580px;margin:7vh auto;background:white;padding:28px;border-radius:16px;box-shadow:0 8px 25px #153c2422}button{background:#176a40;color:white;border:0;border-radius:10px;padding:15px 22px;margin:10px 8px 0 0;font-size:17px;cursor:pointer}.secondary{background:#e6ece8;color:#183b29}li{margin:10px 0}#result{font-weight:600}</style></head><body><main class="box"><h1>GruntWorkCo</h1><h2>${title}</h2><p>${escapeApprovalHtml(data.title || '')}</p><ul>${rows}</ul><h3>Proposed price: $${escapeApprovalHtml(dollars)}</h3><p>Review all details before deciding. Your decision will be recorded.</p>${controls}<p id="result" role="status"></p></main><script>const buttons=[document.getElementById('yes'),document.getElementById('no')];async function decide(decision){if(!confirm('Record your '+decision+' decision?'))return;buttons.forEach(b=>b.disabled=true);try{const q=new URLSearchParams(location.search);const r=await fetch('/api/approval/decide',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jobId:q.get('jobId'),token:q.get('token'),decision})});const data=await r.json();if(!r.ok)throw Error(data.error||'Unable to record decision');document.getElementById('result').textContent='Your decision was recorded. Thank you!';}catch(e){document.getElementById('result').textContent=e.message;buttons.forEach(b=>b.disabled=false)}}if(buttons[0]){buttons[0].onclick=()=>decide('approved');buttons[1].onclick=()=>decide('declined')}</script></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'"}});
}
async function approvalHandler(request,env,url) {
    if (request.method === 'GET' && url.pathname === '/approve') {
        const jobId = url.searchParams.get('jobId') || '';
        const token = url.searchParams.get('token') || '';
        if (!validApprovalInput(jobId,token)) return json({error:'Invalid link'},400);
        const accessToken = await getGoogleAccessToken(env);
        const item = await getApproval(jobId,token,accessToken);
        if (!item) return json({error:'Approval link not found'},404);
        return approvalPage(item,jobId);
    }
    if (request.method !== 'POST') return json({error:'Method not allowed'},405);
    if (!request.headers.get('content-type')?.startsWith('application/json')) return json({error:'JSON required'},415);
    const text = await request.text();
    if (text.length > 2000) return json({error:'Request too large'},413);
    let input; try { input=JSON.parse(text); } catch {return json({error:'Invalid request'},400);}
    const {jobId,token,decision} = input || {};
    if (!validApprovalInput(jobId,token) || !['approved','declined'].includes(decision)) return json({error:'Invalid decision'},400);
    const accessToken = await getGoogleAccessToken(env);
    const item = await getApproval(jobId,token,accessToken);
    if (!item) return json({error:'Approval not found'},404);
    const {data,raw,path} = item;
    if (data.status !== 'pending' || !(Date.now() < Date.parse(data.expiresAt))) return json({error:'Link expired or already used'},409);
    const jobPath = `jobs/${encodeURIComponent(jobId)}`;
    const jobDoc = await readFirestore(jobPath,accessToken);
    if (!jobDoc) return json({error:'Job unavailable'},409);
    const job = unpack(jobDoc);
    const writes = [];
    const now = new Date().toISOString();
    if (data.kind === 'scope') {
        if (job.scopeApproval?.approved || Math.round(Number(job.price)*100) !== data.priceCents) return json({error:'Job changed. Request a new link.'},409);
        const checklistResponse = await fetch(`${FS_BASE}/${jobPath}/checklist?pageSize=300`,{headers:approvalAuth(accessToken)});
        if (!checklistResponse.ok) return json({error:'Unable to verify scope'},409);
        const checklist = await checklistResponse.json();
        const actual = (checklist.documents || []).map(d=>({id:d.name.split('/').pop(),title:unpack(d).title || '',description:unpack(d).description || ''})).sort((a,b)=>a.id.localeCompare(b.id));
        const expected = (data.tasks || []).map(t=>({id:t.id,title:t.title,description:t.description})).sort((a,b)=>a.id.localeCompare(b.id));
        if (actual.length !== expected.length || JSON.stringify(actual)!==JSON.stringify(expected)) return json({error:'Scope changed. Request a new link.'},409);
        if (decision === 'approved') writes.push({update:{name:jobDoc.name,fields:{scopeApproval:{mapValue:{fields:firestoreFields({approved:true,agreedPrice:Number(job.price),tasks:data.tasks,approvalMethod:'customer-link',approvedAt:now,approvalLinkId:path.split('/').pop()})}}}},updateMask:{fieldPaths:['scopeApproval']},currentDocument:{updateTime:jobDoc.updateTime}});
    } else {
        const changeId = data.changeId;
        if (!/^[A-Za-z0-9_-]{1,180}$/.test(changeId)) return json({error:'Invalid proposal'},409);
        const changeDoc = await readFirestore(`${jobPath}/changeRequests/${changeId}`,accessToken);
        if (!changeDoc) return json({error:'Proposal unavailable'},409);
        const change = unpack(changeDoc);
        if (change.status !== 'pending' || change.title !== data.title || change.description !== data.description || change.priceCents !== data.priceCents) return json({error:'Proposal changed. Request a new link.'},409);
        writes.push({update:{name:changeDoc.name,fields:firestoreFields({status:decision,approvalMethod:'customer-link',decidedBy:'customer-link',decidedAt:now})},updateMask:{fieldPaths:['status','approvalMethod','decidedBy','decidedAt']},currentDocument:{updateTime:changeDoc.updateTime}});
    }
    writes.push({update:{name:raw.name,fields:firestoreFields({status:decision,decidedAt:now})},updateMask:{fieldPaths:['status','decidedAt']},currentDocument:{updateTime:raw.updateTime}});
    const result = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents:commit`,{method:'POST',headers:approvalAuth(accessToken),body:JSON.stringify({writes})});
    if (!result.ok) return json({error:'Approval changed or could not be saved. Please contact GruntWorkCo.'},409);
    return json({success:true});
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname === "/approve" || url.pathname === "/api/approval/decide") {
            try { return await approvalHandler(request,env,url); }
            catch (error) { console.error("Approval request failed",error.message); return json({error:"Approval service temporarily unavailable"},500); }
        }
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