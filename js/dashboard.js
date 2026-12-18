const firebaseConfig = {
  apiKey: "AIzaSyCwm51t8NjO1SYkwd88W7_LQu1MA5S0HjA",
  authDomain: "gwc-crm-cms.firebaseapp.com",
  databaseURL: "https://gwc-crm-cms-default-rtdb.firebaseio.com",
  projectId: "gwc-crm-cms",
  storageBucket: "gwc-crm-cms.firebasestorage.app",
  messagingSenderId: "285341391316",
  appId: "1:285341391316:web:da7d9184a64eee6f535e41",
  measurementId: "G-GDWLLYE1N6"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const fs = firebase.firestore();
const rtdb = firebase.database();
let currentEmployee = null;
let currentUser = null;
let leads = [];
let stopLeadListener = null;

// Known setup records. Remove these after deleting test data.
const testDocumentIds = new Set([
    "draft-001",
    "draft-002",
    "setup",
    "test-customer-001"
]);

function isRealRecord(doc) {
    return !testDocumentIds.has(doc.id) &&
           doc.data().isPlaceholder !== true;
}

// Displays loading/errors in one place.
function showMessage(message) {
    document.getElementById("loadingMessage").textContent = message;
}

function showLeadStatus(message) {
    document.getElementById("leadStatus").textContent = message;
}

// ============================================================
// AUTHENTICATION AND EMPLOYEE LOOKUP
// ============================================================

function onStart() {
    auth.onAuthStateChanged(async (user) => {
        if (!user) {
            if (stopLeadListener) stopLeadListener();
            window.location.replace("./sign-in.html");
            return;
        }

        currentUser = user;

        try {
            // Your employee data is stored under UID at RTDB root.
            // If you move it into /employees later, change this path.
            const employeeSnapshot = await rtdb
                .ref(user.uid)
                .once("value");

            const employee = employeeSnapshot.val();

            if (!employee || !employee.role) {
                showMessage("No authorized employee record found.");
                await auth.signOut();
                return;
            }

            currentEmployee = employee;

            // Client-side access check for the UI.
            // Firestore Rules MUST separately enforce access.
            initializeDashboard(employee);

            // Load data ONLY after auth and employee lookup succeed.
            await loadDashboardStats();
            subscribeToLeads();

        } catch (error) {
            console.error("Dashboard initialization error:", error);
            showMessage("Unable to load dashboard: " + error.message);
        }
    });

    initializeLeadForm();

    document.getElementById("refreshBtn")
        .addEventListener("click", loadDashboardStats);

    document.getElementById("leadSearch")
        .addEventListener("input", renderLeads);
}

function initializeDashboard(employee) {
    const name = employee.name || currentUser.email || "Employee";
    const role = employee.role || "employee";

    document.getElementById("welcomeTitle").textContent =
        "Welcome, " + name.split(" ")[0];

    document.getElementById("employeeSidebarName").textContent = name;
    document.getElementById("employeeRole").textContent = role;
    document.getElementById("userRoleBadge").textContent =
        role.toUpperCase();

    document.getElementById("loadingScreen").hidden = true;
    document.getElementById("dashboardApp").hidden = false;
}

// ============================================================
// DASHBOARD STATISTICS
// ============================================================

async function loadDashboardStats() {
    const collections = {
        leads: "leadCount",
        customers: "customerCount",
        quotes: "quoteCount",
        snow_routes: "snowCount",
        projects: "projectCount"
    };

    await Promise.all(
        Object.entries(collections).map(async ([collection, elementId]) => {
            const element = document.getElementById(elementId);

            try {
                const querySnapshot = await fs.collection(collection).get();
                element.textContent =
                    querySnapshot.docs.filter(isRealRecord).length;
            } catch (error) {
                console.error("Could not load " + collection, error);
                element.textContent = "Error";
            }
        })
    );
}

// ============================================================
// LEAD MANAGER
// ============================================================

function subscribeToLeads() {
    // Firestore realtime listener.
    // Detach the old listener if this function runs again.
    if (stopLeadListener) stopLeadListener();

    stopLeadListener = fs.collection("leads").onSnapshot(
        (snapshot) => {
            leads = snapshot.docs
                .filter(isRealRecord)
                .map(doc => ({
                    id: doc.id,
                    ...doc.data()
                }));

            document.getElementById("leadCount").textContent =
                leads.length;

            showLeadStatus(leads.length
                ? leads.length + " lead(s) found."
                : "No leads yet.");

            renderLeads();
        },
        (error) => {
            console.error("Lead listener failed:", error);
            showLeadStatus("Cannot load leads: " + error.message);
        }
    );
}

function renderLeads() {
    const container = document.getElementById("leadList");
    const search = document.getElementById("leadSearch")
        .value.trim().toLowerCase();

    container.replaceChildren();

    const visibleLeads = leads.filter(lead =>
        [lead.name, lead.phone, lead.address, lead.service]
            .some(value => String(value || "")
                .toLowerCase().includes(search))
    );

    if (!visibleLeads.length) {
        const empty = document.createElement("p");
        empty.textContent = "No matching leads.";
        empty.className = "empty-message";
        container.appendChild(empty);
        return;
    }

    visibleLeads.forEach(lead => {
        const card = document.createElement("article");
        card.className = "lead-card";

        const title = document.createElement("h4");
        title.textContent = lead.name || "Unnamed Lead";

        const summary = document.createElement("p");
        summary.textContent =
            [lead.service, lead.phone, lead.address]
                .filter(Boolean).join(" • ");

        const controls = document.createElement("div");
        controls.className = "lead-controls";

        const status = document.createElement("select");
        const currentStatus = lead.status || "new";

        ["new", "quoted", "scheduled", "completed", "archived"]
            .forEach(value => {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = value;
                status.appendChild(option);
            });

        status.value = currentStatus;

        status.addEventListener("change", async () => {
            status.disabled = true;

            try {
                await fs.collection("leads").doc(lead.id).update({
                    status: status.value
                });
                showLeadStatus("Lead status updated.");
            } catch (error) {
                status.value = currentStatus;
                showLeadStatus("Update failed: " + error.message);
            } finally {
                status.disabled = false;
            }
        });

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "Delete";
        deleteButton.className = "delete-btn";

        deleteButton.addEventListener("click", async () => {
            if (!confirm("Permanently delete this lead?")) return;

            deleteButton.disabled = true;

            try {
                await fs.collection("leads").doc(lead.id).delete();
                showLeadStatus("Lead deleted.");
            } catch (error) {
                deleteButton.disabled = false;
                showLeadStatus("Delete failed: " + error.message);
            }
        });

        controls.append(status, deleteButton);
        card.append(title, summary, controls);
        container.appendChild(card);
    });
}

// ============================================================
// CREATE NEW LEAD
// ============================================================

function initializeLeadForm() {
    const form = document.getElementById("leadForm");
    const saveButton = document.getElementById("saveLeadBtn");

    form.addEventListener("submit", async (event) => {
        event.preventDefault();

        if (!currentEmployee || !currentUser) return;

        const name = document.getElementById("leadName").value.trim();
        const phone = document.getElementById("leadPhone").value.trim();
        const address = document.getElementById("leadAddress").value.trim();
        const service = document.getElementById("leadService").value;
        const notes = document.getElementById("leadNotes").value.trim();

        if (!name) return;

        saveButton.disabled = true;
        saveButton.textContent = "Saving...";

        try {
            await fs.collection("leads").add({
                name,
                phone,
                address,
                service,
                notes,
                status: "new",
                source: "dashboard",
                assignedTo: "",
                estimatedPrice: 0,
                createdBy: currentUser.uid,
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                isPlaceholder: false
            });

            form.reset();
            showLeadStatus("New lead saved successfully.");

        } catch (error) {
            console.error("Lead creation failed:", error);
            showLeadStatus("Save failed: " + error.message);
        } finally {
            saveButton.disabled = false;
            saveButton.textContent = "Save Lead";
        }
    });
}

// ============================================================
// LOGOUT
// ============================================================

async function logout() {
    try {
        if (stopLeadListener) stopLeadListener();
        await auth.signOut();
        window.location.replace("./sign-in.html");
    } catch (error) {
        console.error("Logout failed:", error);
    }
}