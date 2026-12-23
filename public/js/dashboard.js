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
const offeredServices = [
    "Snow Removal",
    "Yard Cleanup",
    "Lawn Mowing",
    "Leaf Removal",
    "Gutter Cleaning",
    "General Labor",
    "Plant Watering",
    "Other"
];
function populateServiceDropdown(selectId, selectedService = null) {
    const select = document.getElementById(selectId);

    if (!select) return;

    const previousValue = selectedService ?? select.value;

    select.replaceChildren();

    const services = [...offeredServices];

    // Preserve old services on existing records
    if (previousValue && !services.includes(previousValue)) {
        services.push(previousValue);
    }

    services.forEach(service => {
        select.add(new Option(service, service));
    });

    if (previousValue) {
        select.value = previousValue;
    }
}
const auth = firebase.auth();
const fs = firebase.firestore();
const rtdb = firebase.database();
let currentEmployee = null;
let currentUser = null;
let leads = [];
let stopLeadListener = null;
let stopSnowApplicationListener = null;
let stopSnowRevenueListener = null;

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
            if (stopSnowApplicationListener) stopSnowApplicationListener();
            if (stopSnowRevenueListener) stopSnowRevenueListener();
            if (stopCustomerListener) stopCustomerListener();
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

            document.getElementById("jobSearch")
                .addEventListener("input", renderJobs);

            document.getElementById("jobFilter")
                .addEventListener("change", renderJobs);

            document.getElementById("cancelJobEdit")
                .addEventListener("click", resetJobForm);
            // Load data ONLY after auth and employee lookup succeed.
            await loadDashboardStats();
            subscribeToLeads();
            subscribeToCustomers();
            subscribeToJobs();
            businessManagers.quotes.start();
            businessManagers.snow_routes.start();
            subscribeSnowApplications();
            subscribeSnowRevenue();

        } catch (error) {
            console.error("Dashboard initialization error:", error);
            showMessage("Unable to load dashboard: " + error.message);
        }
    });
    populateServiceDropdown("leadService");
    populateServiceDropdown("jobService");
    populateServiceDropdown("quoteService");
    initializeLeadForm();
    initializeCustomerForm();
    initializeScrollSpy();
    initializeJobForm();
    initializeJobChecklist();
    initializeQuoteManager();
    initializeSnowManager();
    document.getElementById("snowApplicationFilter").addEventListener("change", renderSnowApplications);

    document.getElementById("customerSearch")
    .addEventListener("input", renderCustomers);

    document.getElementById("cancelCustomerEdit")
    .addEventListener("click", resetCustomerForm);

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
    requestAnimationFrame(() => {
        window.dispatchEvent(new Event("scroll"));
    });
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
        jobs: "jobCount"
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
        controls.appendChild(gwcMessageButton(lead, "general"));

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

        if (stopLeadListener) {
            stopLeadListener();
        }
        if (stopSnowApplicationListener) stopSnowApplicationListener();
        if (stopSnowRevenueListener) stopSnowRevenueListener();

        if (stopCustomerListener) {
            stopCustomerListener();
        }

        if (stopJobListener) {
            stopJobListener();
        }
        if (stopChecklistListener) { stopChecklistListener(); stopChecklistListener = null; }
        await auth.signOut();

        window.location.replace("./sign-in.html");

    } catch (error) {

        console.error("Logout failed:", error);

    }

}
// =====================================================
// GRUNTWORKCO CUSTOMER MANAGER
// =====================================================

let customers = [];
let editingCustomerId = null;
let stopCustomerListener = null;


// =====================================================
// LOAD CUSTOMERS
// =====================================================

function subscribeToCustomers() {

    if (stopCustomerListener) {
        stopCustomerListener();
    }

    stopCustomerListener = fs.collection("customers")
        .onSnapshot(

            (snapshot) => {

                customers = snapshot.docs
                    .filter(isRealRecord)
                    .map(doc => ({
                        ...doc.data(),
                        id: doc.id
                    }));

                document.getElementById(
                    "customerCount"
                ).textContent = customers.length;

                showCustomerMessage(
                    customers.length + " customer(s) found."
                );

                renderCustomers();
                populateJobCustomers();
                renderJobs();
                businessManagers.quotes.refreshCustomers();
                businessManagers.snow_routes.refreshCustomers();
            },

            (error) => {

                console.error(
                    "Customer loading error:",
                    error
                );

                showCustomerMessage(
                    "Unable to load customers: " + error.message
                );

            }

        );

}


// =====================================================
// CUSTOMER MESSAGES
// =====================================================

function showCustomerMessage(message) {

    document.getElementById(
        "customerMessage"
    ).textContent = message;

}


// =====================================================
// DISPLAY CUSTOMERS
// =====================================================

function renderCustomers() {

    const container = document.getElementById(
        "customerList"
    );

    const search = document.getElementById(
        "customerSearch"
    ).value.trim().toLowerCase();

    container.replaceChildren();
    const statusPriority = {
        potential: 1,
        prospective: 1,
        active: 2,
        inactive: 3
    };
    const filteredCustomers = customers
    .filter(customer => {
        return [
            customer.name,
            customer.phone,
            customer.email,
            customer.address,
            customer.neighborhood
        ].some(value =>
            String(value || "")
                .toLowerCase()
                .includes(search)
        );
    })
    .sort((a, b) => {
        const aPriority =
            statusPriority[a.status] ?? 4;

        const bPriority =
            statusPriority[b.status] ?? 4;

        if (aPriority !== bPriority) {
            return aPriority - bPriority;
        }

        return (a.name || "").localeCompare(b.name || "");
    });

    if (!filteredCustomers.length) {

        const message = document.createElement("p");

        message.className = "empty-message";

        message.textContent = "No matching customers.";

        container.appendChild(message);

        return;
    }

    filteredCustomers.forEach(customer => {

        const card = document.createElement("article");

        card.className = "customer-card";
        card.tabIndex = 0;
        card.setAttribute("role", "button");
        card.setAttribute("aria-label", "View " + (customer.name || "customer") + " profile");
        const messageButton = gwcMessageButton(customer, "general");
        messageButton.addEventListener("click", event => event.stopPropagation());
        card.appendChild(messageButton);

        card.addEventListener("click", (event) => {

            if (event.target.closest("button")) return;

            openCustomerProfile(customer.id);

        });

        card.addEventListener("keydown", (event) => {

            if (event.target !== card) return;

            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openCustomerProfile(customer.id);
            }

        });
        const name = document.createElement("h4");

        name.textContent = customer.name || "Unnamed Customer";

        const details = document.createElement("p");

        details.textContent = [
            customer.phone,
            customer.email,
            customer.address,
            customer.neighborhood
        ].filter(Boolean).join(" • ");

        const status = document.createElement("span");

        status.className = "customer-status";

        status.textContent = customer.status || "active";

        const controls = document.createElement("div");

        controls.className = "customer-controls";

        const editButton = document.createElement("button");

        editButton.type = "button";
        editButton.className = "btn-secondary";
        editButton.textContent = "Edit";

        editButton.addEventListener("click", () => {
            editCustomer(customer.id);
        });

        const deleteButton = document.createElement("button");

        deleteButton.type = "button";
        deleteButton.className = "delete-btn";
        deleteButton.textContent = "Delete";

        deleteButton.addEventListener("click", () => {
            deleteCustomer(customer.id);
        });

        controls.append(editButton, deleteButton);

        card.append(name, details, status, controls);

        container.appendChild(card);

    });

}


// =====================================================
// SAVE OR UPDATE CUSTOMER
// =====================================================

function initializeCustomerForm() {
    console.log("Customer form initialized!");
    const form = document.getElementById("customerForm");

    const saveButton = document.getElementById(
        "saveCustomerBtn"
    );

    form.addEventListener("submit", async (event) => {

        event.preventDefault();

        if (!currentUser || !currentEmployee) {
            showCustomerMessage("You must be signed in.");
            return;
        }

        const customerData = {

            name: document.getElementById(
                "customerName"
            ).value.trim(),

            phone: document.getElementById(
                "customerPhone"
            ).value.trim(),

            email: document.getElementById(
                "customerEmail"
            ).value.trim(),

            address: document.getElementById(
                "customerAddress"
            ).value.trim(),

            neighborhood: document.getElementById(
                "customerNeighborhood"
            ).value.trim(),

            status: document.getElementById(
                "customerStatus"
            ).value,

            notes: document.getElementById(
                "customerNotes"
            ).value.trim(),

            updatedAt:
                firebase.firestore.FieldValue.serverTimestamp()

        };

        if (!customerData.name) {
            showCustomerMessage("Customer name is required.");
            return;
        }

        saveButton.disabled = true;
        saveButton.textContent = "Saving...";

        try {

            if (editingCustomerId) {

                await fs.collection("customers")
                    .doc(editingCustomerId)
                    .update(customerData);

                showCustomerMessage(
                    "Customer updated successfully."
                );

            } else {

                await fs.collection("customers").add({

                    ...customerData,

                    createdAt:
                        firebase.firestore.FieldValue.serverTimestamp(),

                    createdBy: currentUser.uid,

                    isPlaceholder: false,

                    totalSpent: 0,

                    jobCount: 0

                });

                showCustomerMessage(
                    "Customer added successfully."
                );

            }

            resetCustomerForm();

        } catch (error) {

            console.error("Customer save error:", error);

            showCustomerMessage(
                "Save failed: " + error.message
            );

        } finally {

            saveButton.disabled = false;
            saveButton.textContent = "Save Customer";

        }

    });

}


// =====================================================
// EDIT CUSTOMER
// =====================================================

function editCustomer(id) {

    const customer = customers.find(
        customer => customer.id === id
    );

    if (!customer) return;

    editingCustomerId = id;

    document.getElementById("customerName").value =
        customer.name || "";

    document.getElementById("customerPhone").value =
        customer.phone || "";

    document.getElementById("customerEmail").value =
        customer.email || "";

    document.getElementById("customerAddress").value =
        customer.address || "";

    document.getElementById("customerNeighborhood").value =
        customer.neighborhood || "";

    document.getElementById("customerStatus").value =
        customer.status || "active";

    document.getElementById("customerNotes").value =
        customer.notes || "";

    document.getElementById("customerFormTitle").textContent =
        "Edit Customer";

    document.getElementById("saveCustomerBtn").textContent =
        "Update Customer";

    document.getElementById("cancelCustomerEdit").hidden = false;

    document.getElementById("customerForm").scrollIntoView({
        behavior: "smooth",
        block: "start"
    });

}


// =====================================================
// RESET FORM
// =====================================================

function resetCustomerForm() {

    editingCustomerId = null;

    document.getElementById("customerForm").reset();

    document.getElementById("customerFormTitle").textContent =
        "Add Customer";

    document.getElementById("saveCustomerBtn").textContent =
        "Save Customer";

    document.getElementById("cancelCustomerEdit").hidden = true;

}


// =====================================================
// DELETE CUSTOMER
// =====================================================

async function deleteCustomer(id) {

    const customer = customers.find(
        customer => customer.id === id
    );

    if (!customer) return;

    const confirmed = confirm(
        "Permanently delete " +
        (customer.name || "this customer") +
        "?"
    );

    if (!confirmed) return;

    try {

        await fs.collection("customers")
            .doc(id)
            .delete();

        if (editingCustomerId === id) {
            resetCustomerForm();
        }

        showCustomerMessage("Customer deleted.");

    } catch (error) {

        console.error("Customer deletion failed:", error);

        showCustomerMessage(
            "Delete failed: " + error.message
        );

    }

}

// =====================================================
// SCROLLSPY NAVIGATION
// =====================================================

function initializeScrollSpy() {

    const links = document.querySelectorAll(".side-nav a");

    const sections = [
        { id: "overview", nav: "#overview" },
        { id: "businessStats", nav: "#businessStats" },
        { id: "leads", nav: "#leads" },
        { id: "customers", nav: "#customers" },
        { id: "jobs", nav: "#jobs" },
        { id: "quotes", nav: "#quotes" },
        { id: "snowApplications", nav: "#snowApplications" },
        { id: "snowRoutes", nav: "#snowRoutes" }
    ];

    function updateActiveSection() {

        const scrollPosition = window.scrollY + 120;

        let activeNav = "#top";

        sections.forEach(section => {

            const element = document.getElementById(section.id);

            if (element && element.offsetTop <= scrollPosition) {
                activeNav = section.nav;
            }

        });

        links.forEach(link => {

            const isActive =
                link.getAttribute("href") === activeNav;

            link.classList.toggle("active", isActive);

            if (isActive) {
                link.setAttribute("aria-current", "location");
            } else {
                link.removeAttribute("aria-current");
            }

        });

    }

    let ticking = false;

    window.addEventListener("scroll", () => {

        if (!ticking) {

            window.requestAnimationFrame(() => {
                updateActiveSection();
                ticking = false;
            });

            ticking = true;

        }

    }, { passive: true });

    window.addEventListener("resize", updateActiveSection);

    window.addEventListener("hashchange", updateActiveSection);

    updateActiveSection();
}

let activeProfileCustomerId = null;

function setProfileText(id, value) {
    document.getElementById(id).textContent =
        value || "Not provided";
}

async function openCustomerProfile(customerId) {

    const customer = customers.find(
        customer => customer.id === customerId
    );

    if (!customer) return;

    activeProfileCustomerId = customerId;

    setProfileText("profileCustomerName", customer.name);
    setProfileText("profileCustomerStatus", customer.status || "active");

    setProfileText("profilePhone", customer.phone);
    setProfileText("profileEmail", customer.email);
    setProfileText("profileAddress", customer.address);
    setProfileText("profileNeighborhood", customer.neighborhood);
    setProfileText("profileNotes", customer.notes || "No notes available.");

    document.getElementById("customerProfileModal").hidden = false;

    const jobsContainer = document.getElementById("profileJobs");

    jobsContainer.replaceChildren();

    const loading = document.createElement("p");
    loading.textContent = "Loading jobs...";
    jobsContainer.appendChild(loading);

    try {

        const snapshot = await fs.collection("jobs")
            .where("customerId", "==", customerId)
            .get();

        // Avoid updating a profile that has since been closed
        // or switched to another customer.
        if (activeProfileCustomerId !== customerId) return;

        jobsContainer.replaceChildren();

        if (snapshot.empty) {
            const empty = document.createElement("p");
            empty.textContent = "No linked jobs found.";
            jobsContainer.appendChild(empty);
            return;
        }

        snapshot.forEach(doc => {

            const job = doc.data();

            const card = document.createElement("div");
            card.className = "job-history-card";

            const title = document.createElement("h4");
            title.textContent = job.title || job.service || "Untitled Job";

            const description = document.createElement("p");
            description.textContent = job.notes || "No notes.";

            const details = document.createElement("p");
            details.textContent = [
                job.service,
                job.status
            ].filter(Boolean).join(" • ");

            card.append(title, description, details);
            jobsContainer.appendChild(card);

        });

    } catch (error) {

        if (activeProfileCustomerId !== customerId) return;

        jobsContainer.replaceChildren();

        const message = document.createElement("p");
        message.textContent = "Unable to load jobs: " + error.message;
        jobsContainer.appendChild(message);

    }

}

function closeCustomerProfile() {
    activeProfileCustomerId = null;
    document.getElementById("customerProfileModal").hidden = true;
}

document.getElementById("closeCustomerProfile")
    .addEventListener("click", closeCustomerProfile);

document.getElementById("customerProfileModal")
    .addEventListener("click", (event) => {
        if (event.target.id === "customerProfileModal") {
            closeCustomerProfile();
        }
    });

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
        closeCustomerProfile();
    }
});

// =====================================================
// GRUNTWORKCO JOB MANAGER
// =====================================================

let jobs = [];
let editingJobId = null;
let stopJobListener = null;

function showJobMessage(message) {
    document.getElementById("jobMessage").textContent = message;
}

function populateJobCustomers() {
    const select = document.getElementById("jobCustomer");
    const previousValue = select.value;

    select.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Select customer";
    select.appendChild(placeholder);

    [...customers]
        .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
        .forEach(customer => {
            const option = document.createElement("option");
            option.value = customer.id;
            option.textContent = customer.name || "Unnamed Customer";
            select.appendChild(option);
        });

    select.value = previousValue;

    if (!select.value) select.value = "";
}

function subscribeToJobs() {
    if (stopJobListener) stopJobListener();

    stopJobListener = fs.collection("jobs").onSnapshot(
        snapshot => {
            jobs = snapshot.docs
            .filter(doc => doc.id !== "draft-001")
            .map(doc => ({
                ...doc.data(),
                id: doc.id
            }));
            document.getElementById("jobCount").textContent = jobs.length;
            renderJobs();
            showJobMessage(jobs.length + " job(s) found.");
        },
        error => {
            console.error("Jobs loading error:", error);
            showJobMessage("Unable to load jobs: " + error.message);
        }
    );
}

function renderJobs() {
    const container = document.getElementById("jobList");
    const search = document.getElementById("jobSearch")
        .value.trim().toLowerCase();
    const filter = document.getElementById("jobFilter").value;

    container.replaceChildren();

    const visibleJobs = jobs
        .filter(job => filter === "all" || job.status === filter)
        .filter(job => {
            const customer = customers.find(c => c.id === job.customerId);
            const customerName = customer?.name || "";

            return [
                job.title,
                job.service,
                job.notes,
                customerName
            ].some(value =>
                String(value || "").toLowerCase().includes(search)
            );
        })
        .sort((a, b) =>
            (a.scheduledDate || "9999").localeCompare(
                b.scheduledDate || "9999"
            )
        );

    if (!visibleJobs.length) {
        const empty = document.createElement("p");
        empty.textContent = "No matching jobs.";
        container.appendChild(empty);
        return;
    }

    visibleJobs.forEach(job => {
        const customer = customers.find(c => c.id === job.customerId);

        const card = document.createElement("article");
        card.className = "job-card";
        // Make the entire job card clickable
        card.tabIndex = 0;

        card.setAttribute("role", "button");

        card.setAttribute(
            "aria-label",
            "View job details: " + (job.title || "Untitled Job")
        );

        card.addEventListener("click", (event) => {

            // Don't open the popup when clicking Edit
            if (event.target.closest("button")) {
                return;
            }

            openJobProfile(job.id);

        });

        card.addEventListener("keydown", (event) => {

            if (event.target !== card) return;

            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openJobProfile(job.id);
            }

        });
        const title = document.createElement("h4");
        title.textContent = job.title || "Untitled Job";

        const details = document.createElement("p");
        details.textContent = [
            customer?.name || "Unknown Customer",
            job.service,
            job.scheduledDate || "Unscheduled",
            job.status
        ].filter(Boolean).join(" • ");

        const price = document.createElement("p");
        price.textContent =
            "$" + Number(job.price || 0).toFixed(2) +
            " • " + (job.paymentStatus || "unpaid");

        const controls = document.createElement("div");
        controls.className = "job-controls";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.className = "btn-secondary";
        editButton.textContent = "Edit";
        editButton.addEventListener("click", () => editJob(job.id));

        controls.appendChild(editButton);
        card.append(title, details, price, controls);
        container.appendChild(card);
    });
}

function initializeJobForm() {
    const form = document.getElementById("jobForm");
    const saveButton = document.getElementById("saveJobBtn");

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (!currentUser || !currentEmployee) {
            showJobMessage("You must be signed in.");
            return;
        }

        const customerId = document.getElementById("jobCustomer").value;
        const title = document.getElementById("jobTitle").value.trim();
        const price = Number(document.getElementById("jobPrice").value);

        if (!customerId || !title || !Number.isFinite(price) || price < 0) {
            showJobMessage("Enter a customer, title, and valid price.");
            return;
        }

        const jobData = {
            customerId,
            title,
            service: document.getElementById("jobService").value,
            scheduledDate: document.getElementById("jobDate").value,
            status: document.getElementById("jobStatus").value,
            price,
            paymentReceived: 0,
            paymentReceivedCents: 0,
            paymentStatus: "unpaid",
            notes: document.getElementById("jobNotes").value.trim(),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        // Protect payment information on existing jobs.
        if (editingJobId) {

            const existingJob = jobs.find(
                job => job.id === editingJobId
            );

            if (existingJob) {

                // Payment status is controlled by payment records.
                delete jobData.paymentStatus;

                // Approved prices cannot be changed directly.
                if (existingJob.scopeApproval?.approved) {
                    delete jobData.price;
                }

            }
        }
        saveButton.disabled = true;
        saveButton.textContent = "Saving...";

        try {
            if (editingJobId) {
                await fs.collection("jobs")
                    .doc(editingJobId).update(jobData);
                showJobMessage("Job updated.");
            } else {
                await fs.collection("jobs").add({
                    ...jobData,
                    createdBy: currentUser.uid,
                    createdAt: firebase.firestore.FieldValue.serverTimestamp()
                });
                showJobMessage("Job created.");
            }

            resetJobForm();
        } catch (error) {
            console.error("Job save error:", error);
            showJobMessage("Save failed: " + error.message);
        } finally {
            saveButton.disabled = false;
            saveButton.textContent = editingJobId ? "Update Job" : "Save Job";
        }
    });
}

function editJob(id) {
    const job = jobs.find(j => j.id === id);
    if (!job) return;

    editingJobId = id;

    document.getElementById("jobCustomer").value = job.customerId || "";
    document.getElementById("jobTitle").value = job.title || "";
    populateServiceDropdown("jobService", job.service || "Other");
    document.getElementById("jobDate").value = job.scheduledDate || "";
    document.getElementById("jobStatus").value = job.status || "scheduled";
    document.getElementById("jobPrice").value = job.price ?? 0;
    document.getElementById("jobPaymentStatus").value =
        job.paymentStatus || "unpaid";
    document.getElementById("jobPaymentStatus").disabled = true;
    document.getElementById("jobNotes").value = job.notes || "";

    document.getElementById("jobFormTitle").textContent = "Edit Job";
    document.getElementById("saveJobBtn").textContent = "Update Job";
    document.getElementById("cancelJobEdit").hidden = false;

    document.getElementById("jobForm").scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

function resetJobForm() {
    editingJobId = null;
    document.getElementById("jobForm").reset();
    document.getElementById("jobFormTitle").textContent = "Create Job";
    document.getElementById("saveJobBtn").textContent = "Save Job";
    document.getElementById("cancelJobEdit").hidden = true;
    document.getElementById("jobPaymentStatus").disabled = false;
}

// =====================================================
// JOB PROFILE MODAL
// =====================================================

let activeProfileJobId = null;
let previousJobFocus = null;
let stopChecklistListener = null;

function setJobProfileText(id, value) {
    document.getElementById(id).textContent =
        value === null || value === undefined || value === ""
            ? "Not provided"
            : String(value);
}

function openJobProfile(jobId) {

    const job = jobs.find(job => job.id === jobId);

    if (!job) return;

    activeProfileJobId = jobId;
    previousJobFocus = document.activeElement;

    const customer = customers.find(
        customer => customer.id === job.customerId
    );

    setJobProfileText("profileJobTitle", job.title);
    setJobProfileText("profileJobStatus", job.status);
    setJobProfileText("profileJobCustomer", customer?.name);
    setJobProfileText("profileJobService", job.service);
    setJobProfileText("profileJobDate", job.scheduledDate);

    const price = Number(job.price);

    setJobProfileText(
        "profileJobPrice",
        Number.isFinite(price)
            ? "$" + price.toFixed(2)
            : "Not provided"
    );

    setJobProfileText("profileJobPayment", job.paymentStatus);
    setJobProfileText("profileJobNotes", job.notes || "No notes available.");

    const modal = document.getElementById("jobProfileModal");

    modal.hidden = false;

    modal.querySelector(".modal-content").focus();
    subscribeJobChecklist(jobId);
    loadJobScopeApproval(jobId);
    loadJobPaymentSummary(jobId);
    loadJobPaymentHistory(jobId);
    loadJobPaymentCorrections(jobId);
    loadJobChangeRequests(jobId);
    gwcLoadSquarePaymentLink(jobId);
    gwcLoadApprovalNotifications();
    gwcLoadPendingChangeLinks(jobId);
    const approvalLinkBox = document.getElementById('gwcApprovalLinkOutput');
    if (approvalLinkBox) approvalLinkBox.value = '';
    const approvalLinkStatus = document.getElementById('gwcApprovalLinkStatus');
    if (approvalLinkStatus) approvalLinkStatus.textContent = '';
    const msgArea = document.getElementById("gwcJobMessage");
    msgArea.replaceChildren();
    if (customer) msgArea.appendChild(gwcMessageButton(customer, "general"));
}

function closeJobProfile() {
    if (stopChecklistListener) { stopChecklistListener(); stopChecklistListener = null; }

    activeProfileJobId = null;

    document.getElementById("jobProfileModal").hidden = true;

    if (previousJobFocus?.isConnected) {
        previousJobFocus.focus();
    }
}

// Close button
document.getElementById("closeJobProfile")
    .addEventListener("click", closeJobProfile);

// Click outside modal
document.getElementById("jobProfileModal")
    .addEventListener("click", event => {

        if (event.target.id === "jobProfileModal") {
            closeJobProfile();
        }

    });

// Escape key
document.addEventListener("keydown", event => {

    if (event.key === "Escape" &&
        !document.getElementById("jobProfileModal").hidden) {

        closeJobProfile();
    }

});

// Edit job from modal
document.getElementById("editProfileJob")
    .addEventListener("click", () => {

        const jobId = activeProfileJobId;

        closeJobProfile();

        if (jobId) {
            editJob(jobId);
        }

    });
// ============================================================
// GRUNTWORKCO QUOTES + SNOW ROUTES
// ============================================================

const businessManagers = {};

function setupBusinessManager(config) {
    const $ = id => document.getElementById(id);
    const collection = fs.collection(config.collection);

    let records = [];
    let editingId = null;
    let unsubscribe = null;

    const form = $(config.form);
    const saveButton = $(config.saveButton);
    const cancelButton = $(config.cancelButton);
    const message = $(config.message);
    const list = $(config.list);

    function notify(text) {
        message.textContent = text;
    }

    function customerName(id) {
        return customers.find(c => c.id === id)?.name || "Unknown Customer";
    }

    function refreshCustomers() {
        const select = $(config.customerSelect);
        const previousValue = select.value;

        select.replaceChildren();

        const placeholder = new Option("Select customer", "");
        select.add(placeholder);

        customers
            .filter(customer => customer.id !== "draft-001")
            .sort((a, b) =>
                (a.name || "").localeCompare(b.name || "")
            )
            .forEach(customer => {
                const option = new Option(
                    customer.name || "Unnamed Customer",
                    customer.id
                );

                select.add(option);
            });

        if (customers.some(c => c.id === previousValue)) {
            select.value = previousValue;
        }
    }

    function reset() {
        editingId = null;
        form.reset();
        $(config.title).textContent = config.newTitle;
        saveButton.textContent = config.saveText;
        cancelButton.hidden = true;
        config.afterReset?.();
    }

    function edit(id) {
        const record = records.find(r => r.id === id);
        if (!record) return;

        editingId = id;
        config.fill(record);

        $(config.title).textContent = config.editTitle;
        saveButton.textContent = "Update";
        cancelButton.hidden = false;

        form.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function render() {
        const search = $(config.search).value.trim().toLowerCase();
        const filter = config.filter ? $(config.filter).value : "all";

        list.replaceChildren();

        const visible = records
            .filter(r => filter === "all" || r.status === filter)
            .filter(r => {
                const haystack = [
                    customerName(r.customerId),
                    ...config.searchFields(r)
                ].join(" ").toLowerCase();

                return haystack.includes(search);
            })
            .sort(config.sort);

        if (!visible.length) {
            const empty = document.createElement("p");
            empty.className = "empty-message";
            empty.textContent = "No matching records.";
            list.appendChild(empty);
            return;
        }

        visible.forEach(record => {
            const card = document.createElement("article");
            card.className = "business-record-card checklist-task-card";

            const title = document.createElement("h4");
            title.textContent = config.cardTitle(record);

            const details = document.createElement("p");
            details.textContent = config.cardDetails(record, customerName);

            const buttons = document.createElement("div");
            buttons.className = "business-record-actions";

            const editButton = document.createElement("button");
            editButton.type = "button";
            editButton.className = "btn-secondary";
            editButton.textContent = "Edit";
            editButton.addEventListener("click", () => edit(record.id));

            buttons.append(editButton);

            if (config.extraAction) {
                const extra = config.extraAction(record, notify);
                if (extra) buttons.append(extra);
            }

            card.append(title, details, buttons);
            list.appendChild(card);
        });
    }

    function start() {
        if (unsubscribe) unsubscribe();

        unsubscribe = collection.onSnapshot(
            snapshot => {
                if (config.collection === "snow_routes") gwcRenderRouteBoard(snapshot.docs);
                records = snapshot.docs
                    .filter(doc => doc.id !== "draft-001")
                    .map(doc => ({ ...doc.data(), id: doc.id }));

                if (config.counter && $(config.counter)) {
                    $(config.counter).textContent = records.length;
                }

                notify(records.length + " record(s) found.");
                render();
            },
            error => {
                console.error(config.collection, error);
                notify("Load failed: " + error.message);
            }
        );
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (!currentUser || !currentEmployee) {
            notify("You must be signed in.");
            return;
        }

        let data;

        try {
            data = config.collect();
        } catch (error) {
            notify(error.message);
            return;
        }

        saveButton.disabled = true;

        try {
            const timestamp = firebase.firestore.FieldValue.serverTimestamp();

            if (editingId) {
                await collection.doc(editingId).update({
                    ...data,
                    updatedAt: timestamp
                });
                notify("Updated successfully.");
            } else {
                await collection.add({
                    ...data,
                    createdBy: currentUser.uid,
                    createdAt: timestamp,
                    updatedAt: timestamp
                });
                notify("Created successfully.");
            }

            reset();
        } catch (error) {
            console.error(error);
            notify("Save failed: " + error.message);
        } finally {
            saveButton.disabled = false;
            saveButton.textContent = editingId ? "Update" : config.saveText;
        }
    });

    cancelButton.addEventListener("click", reset);
    $(config.search).addEventListener("input", render);

    if (config.filter) {
        $(config.filter).addEventListener("change", render);
    }

    businessManagers[config.collection] = {
        start,
        stop: () => {
            if (unsubscribe) unsubscribe();
            unsubscribe = null;
        },
        refreshCustomers: () => {
            refreshCustomers();
            render();
        }
    };

    refreshCustomers();
}


// ============================================================
// QUOTE MANAGER
// ============================================================

function initializeQuoteManager() {
    const $ = id => document.getElementById(id);

    const money = value => {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0) {
            throw new Error("Enter a valid nonnegative amount.");
        }
        return Math.round(n * 100) / 100;
    };

    function updateTotal() {
        const subtotal = Number($("quoteSubtotal").value) || 0;
        const extra = Number($("quoteExtra").value) || 0;

        $("quoteTotal").textContent =
            "$" + (subtotal + extra).toFixed(2);
    }

    $("quoteSubtotal").addEventListener("input", updateTotal);
    $("quoteExtra").addEventListener("input", updateTotal);

    setupBusinessManager({
        collection: "quotes",
        form: "quoteForm",
        customerSelect: "quoteCustomer",
        saveButton: "saveQuoteBtn",
        cancelButton: "cancelQuoteEdit",
        message: "quoteMessage",
        list: "quoteList",
        title: "quoteFormTitle",
        newTitle: "Create Quote",
        editTitle: "Edit Quote",
        saveText: "Save Quote",
        search: "quoteSearch",
        filter: "quoteFilter",
        counter: "quoteCount",

        collect: () => {
            const customerId = $("quoteCustomer").value;
            if (!customerId) throw new Error("Select a customer.");

            const subtotal = money($("quoteSubtotal").value);
            const extra = money($("quoteExtra").value);

            return {
                customerId,
                service: $("quoteService").value,
                description: $("quoteDescription").value.trim(),
                subtotal,
                additionalCharges: extra,
                total: money(subtotal + extra),
                status: $("quoteStatus").value
            };
        },

        fill: r => {
            $("quoteCustomer").value = r.customerId || "";

            // Populate services, including older services
            populateServiceDropdown(
                "quoteService",
                r.service || "Other"
            );

            $("quoteDescription").value = r.description || "";
            $("quoteSubtotal").value = r.subtotal ?? 0;
            $("quoteExtra").value = r.additionalCharges ?? 0;
            $("quoteStatus").value = r.status || "draft";

            updateTotal();
        },

        afterReset: updateTotal,

        searchFields: r => [r.service, r.description, r.status],

        cardTitle: r => r.service || "Quote",

        cardDetails: (r, customerName) =>
            customerName(r.customerId) + " • $" +
            Number(r.total || 0).toFixed(2) +
            " • " + (r.status || "draft"),

        sort: (a, b) => {
            const priority = { draft: 0, sent: 1, accepted: 2, declined: 3 };
            return (priority[a.status] ?? 4) - (priority[b.status] ?? 4);
        },

        extraAction: (r, notify) => {
            if (r.status !== "accepted" || r.convertedJobId) return null;

            const button = document.createElement("button");
            button.type = "button";
            button.className = "btn-primary";
            button.textContent = "Create Job";

            button.addEventListener("click", async () => {
                if (!confirm("Create a job from this accepted quote?")) return;

                button.disabled = true;

                try {
                    const jobId = "quote_" + r.id;
                    const jobRef = fs.collection("jobs").doc(jobId);
                    const quoteRef = fs.collection("quotes").doc(r.id);

                    await fs.runTransaction(async transaction => {
                        const quoteSnap = await transaction.get(quoteRef);
                        const jobSnap = await transaction.get(jobRef);

                        if (!quoteSnap.exists) throw new Error("Quote no longer exists.");

                        const quote = quoteSnap.data();

                        if (quote.status !== "accepted") {
                            throw new Error("Quote must be accepted first.");
                        }

                        if (quote.convertedJobId || jobSnap.exists) {
                            throw new Error("This quote was already converted.");
                        }

                        transaction.set(jobRef, {
                            customerId: quote.customerId,
                            title: quote.service + " Job",
                            service: quote.service,
                            notes: quote.description || "",
                            scheduledDate: "",
                            status: "scheduled",
                            price: quote.total,
                            paymentReceived: 0,
            paymentReceivedCents: 0,
            paymentStatus: "unpaid",
                            quoteId: r.id,
                            createdAt: firebase.firestore.FieldValue.serverTimestamp()
                        });

                        transaction.update(quoteRef, {
                            convertedJobId: jobId,
                            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                        });
                    });

                    notify("Job created from quote.");
                } catch (error) {
                    notify("Conversion failed: " + error.message);
                } finally {
                    button.disabled = false;
                }
            });

            return button;
        }
    });
}


// ============================================================
// SNOW ROUTE MANAGER
// ============================================================

function initializeSnowManager() {
    const $ = id => document.getElementById(id);
    const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Denver",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(new Date());
    setupBusinessManager({
        collection: "snow_routes",
        form: "snowForm",
        customerSelect: "snowCustomer",
        saveButton: "saveSnowBtn",
        cancelButton: "cancelSnowEdit",
        message: "snowMessage",
        list: "snowList",
        title: "snowFormTitle",
        newTitle: "Add Snow Route Stop",
        editTitle: "Edit Snow Route Stop",
        saveText: "Save Stop",
        search: "snowSearch",
        counter: "snowCount",

        collect: () => {
            const customerId = $("snowCustomer").value;
            const address = $("snowAddress").value.trim();
            const routeOrder = Number($("snowOrder").value);
            const price = Number($("snowPrice").value);

            if (!customerId || !address) {
                throw new Error("Select a customer and enter an address.");
            }

            if (!Number.isSafeInteger(routeOrder) || routeOrder < 1) {
                throw new Error("Route order must be a positive whole number.");
            }

            if (!Number.isFinite(price) || price < 0) {
                throw new Error("Enter a valid price.");
            }

            return {
                customerId,
                address,
                routeOrder,
                pricePerVisit: Math.round(price * 100) / 100,
                driveway: $("snowDriveway").checked,
                sidewalk: $("snowSidewalk").checked,
                walkway: $("snowWalkway").checked,
                iceMelt: $("snowIceMelt").checked,
                active: $("snowActive").value === "active",
                notes: $("snowNotes").value.trim()
            };
        },

        fill: r => {
            $("snowCustomer").value = r.customerId || "";
            $("snowAddress").value = r.address || "";
            $("snowOrder").value = r.routeOrder ?? 1;
            $("snowPrice").value = r.pricePerVisit ?? 0;
            $("snowDriveway").checked = !!r.driveway;
            $("snowSidewalk").checked = !!r.sidewalk;
            $("snowWalkway").checked = !!r.walkway;
            $("snowIceMelt").checked = !!r.iceMelt;
            $("snowActive").value = r.active ? "active" : "inactive";
            $("snowNotes").value = r.notes || "";
        },

        searchFields: r => [r.address, r.notes],

        cardTitle: r => "Stop #" + (r.routeOrder ?? "?"),

        cardDetails: (r, customerName) =>
            customerName(r.customerId) + " • " +
            (r.address || "No address") + " • $" +
            Number(r.pricePerVisit || 0).toFixed(2) +
            " • " + (r.active ? "Active" : "Inactive"),

        sort: (a, b) =>
            Number(b.active) - Number(a.active) ||
            Number(a.routeOrder || 9999) - Number(b.routeOrder || 9999),

        extraAction: () => null
    });

    $("snowCustomer").addEventListener("change", () => {
        const customer = customers.find(
            c => c.id === $("snowCustomer").value
        );

        if (customer && !$("snowAddress").value.trim()) {
            $("snowAddress").value = customer.address || "";
        }
    });
}
// SNOW APPLICATION REVIEW: all estimates stay inside the authenticated CRM.
const SNOW_RATES = { base: 35, driveway: { "1": 10, "2": 15, "3": 20, "4": 30, "5": 40 }, iceMelt: 15 };
let snowApplications = [];
function snowMoney(n) { return "$" + Number(n).toFixed(2); }
function estimateSnow(a) {
    if (a.requiresManualQuote || (a.driveway && !Object.prototype.hasOwnProperty.call(SNOW_RATES.driveway, String(a.drivewaySize)))) return null;
    return SNOW_RATES.base + (a.driveway ? SNOW_RATES.driveway[String(a.drivewaySize)] : 0) + (a.iceMelt ? SNOW_RATES.iceMelt : 0);
}
function snowNode(tag, text, className) {
    const el = document.createElement(tag);
    el.textContent = text;
    if (className) el.className = className;
    return el;
}
function snowStatus(text) { document.getElementById("snowApplicationStatus").textContent = text; }
function subscribeSnowApplications() {
    if (stopSnowApplicationListener) stopSnowApplicationListener();
    stopSnowApplicationListener = fs.collection("snow_applications").onSnapshot(snapshot => {
        snowApplications = snapshot.docs.filter(isRealRecord).map(doc => ({ id: doc.id, ...doc.data() }));
        document.getElementById("snowApplicationCount").textContent = snowApplications.filter(a => (a.status || "pending") === "pending").length;
        snowStatus(snowApplications.length + " application(s) loaded.");
        renderSnowApplications();
    }, error => { console.error("Snow applications:", error); snowStatus("Cannot load applications: " + error.message); });
}
function subscribeSnowRevenue() {
    if (stopSnowRevenueListener) stopSnowRevenueListener();
    stopSnowRevenueListener = fs.collection("snow_routes").onSnapshot(snapshot => {
        const active = snapshot.docs.filter(isRealRecord).map(d => d.data()).filter(r => r.active === true);
        const total = active.reduce((sum, r) => sum + (Number(r.pricePerVisit) || 0), 0);
        document.getElementById("snowProjectedRevenue").textContent = snowMoney(total);
    }, error => { console.error("Route revenue:", error); document.getElementById("snowProjectedRevenue").textContent = "Unavailable"; });
}
function renderSnowApplications() {
    const list = document.getElementById("snowApplicationList");
    const filter = document.getElementById("snowApplicationFilter").value;
    list.replaceChildren();
    const visible = snowApplications.filter(a => filter === "all" || (a.status || "pending") === filter);
    if (!visible.length) { list.appendChild(snowNode("p", "No applications in this view.")); return; }
    visible.forEach(a => {
        const card = snowNode("article", "", "business-record-card");
        card.appendChild(snowNode("h3", a.name || "Unnamed applicant"));
        card.appendChild(snowNode("p", [a.address, a.neighborhood, a.phone, a.email].filter(Boolean).join(" • ")));
        card.appendChild(snowNode("p", "Services: " + [a.driveway ? "Driveway (" + (a.drivewaySize || "?") + "-car)" : null, "Sidewalk + walkway standard package", a.iceMelt ? "Ice melt" : null].filter(Boolean).join(", ")));
        card.appendChild(snowNode("p", "Frequency: " + (a.frequency || "Not specified") + " | Status: " + (a.status || "pending")));
        if (a.notes) card.appendChild(snowNode("p", "Notes: " + a.notes));
        const calculated = estimateSnow(a);
        const estimate = typeof a.estimatedPrice === "number" && Number.isFinite(a.estimatedPrice) ? a.estimatedPrice : calculated;
        card.appendChild(snowNode("p", "Internal estimate: " + (estimate === null ? "Manual review" : snowMoney(estimate))));
        card.appendChild(gwcMessageButton(a, "snow", estimate));
        if (["active", "declined"].includes(a.status)) { list.appendChild(card); return; }
        const label = snowNode("label", "Final price per visit ($), after property review");
        const price = document.createElement("input");
        price.type = "number"; price.min = "0"; price.max = "10000"; price.step = "0.01";
        price.value = a.approvedPrice ?? (estimate ?? "");
        label.appendChild(price); card.appendChild(label);
        const eligibleLabel = snowNode("label", " Neighborhood address verified");
        const eligible = document.createElement("input"); eligible.type = "checkbox";
        eligible.checked = a.neighborhoodApproved === true;
        eligibleLabel.prepend(eligible); card.appendChild(eligibleLabel);
        const agreedLabel = snowNode("label", " Customer agreed to final price and service terms");
        const agreed = document.createElement("input"); agreed.type = "checkbox";
        agreedLabel.prepend(agreed); card.appendChild(agreedLabel);
        const controls = snowNode("div", "", "business-record-actions");
        const quote = snowNode("button", "Save Reviewed Quote", "btn-secondary"); quote.type = "button";
        const activate = snowNode("button", "Activate Route", "btn-primary"); activate.type = "button";
        const decline = snowNode("button", "Decline", "delete-btn"); decline.type = "button";
        const buttons = [quote, activate, decline];
        function validPrice() { const n = Number(price.value); if (!price.value || !Number.isFinite(n) || n < 0 || n > 10000) throw new Error("Enter a valid final price."); return Math.round(n * 100) / 100; }
        async function run(action) { buttons.forEach(b => b.disabled = true); try { await action(); snowStatus("Application updated."); } catch(e) { console.error(e); snowStatus("Action failed: " + e.message); } finally { buttons.forEach(b => b.disabled = false); } }
        quote.addEventListener("click", () => run(async () => {
            const amount = validPrice();
            await fs.collection("snow_applications").doc(a.id).update({ approvedPrice: amount, neighborhoodApproved: eligible.checked, status: "quoted", pricingStatus: "reviewed", reviewedBy: currentUser.uid, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        }));
        activate.addEventListener("click", () => run(async () => {
            const amount = validPrice();
            if (!eligible.checked) throw new Error("Verify the neighborhood address first.");
            if (!agreed.checked) throw new Error("Confirm customer agreement first.");
            if (!confirm("Activate this customer at " + snowMoney(amount) + " per visit?")) return;
            const appRef = fs.collection("snow_applications").doc(a.id);
            const customerRef = fs.collection("customers").doc("snowapp_" + a.id);
            const routeRef = fs.collection("snow_routes").doc("snowapp_" + a.id);
            await fs.runTransaction(async tx => {
                const [appSnap, customerSnap, routeSnap] = await Promise.all([tx.get(appRef), tx.get(customerRef), tx.get(routeRef)]);
                if (!appSnap.exists || ["active", "declined"].includes(appSnap.data().status)) throw new Error("Application is no longer eligible.");
                if (customerSnap.exists || routeSnap.exists) throw new Error("Linked customer or route already exists. Review manually.");
                const app = appSnap.data();
                tx.set(customerRef, { name: app.name || "", phone: app.phone || "", email: app.email || "", address: app.address || "", neighborhood: app.neighborhood || "", status: "active", notes: app.notes || "", sourceApplicationId: a.id, createdBy: currentUser.uid, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
                tx.set(routeRef, { customerId: customerRef.id, sourceApplicationId: a.id, address: app.address || "", routeOrder: 999, pricePerVisit: amount, driveway: !!app.driveway, drivewaySize: app.drivewaySize || "", sidewalk: true, walkway: true, iceMelt: !!app.iceMelt, active: true, notes: app.notes || "", createdBy: currentUser.uid, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
                tx.update(appRef, { status: "active", approvedPrice: amount, neighborhoodApproved: true, pricingStatus: "agreed", customerId: customerRef.id, snowRouteId: routeRef.id, reviewedBy: currentUser.uid, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
            });
        }));
        decline.addEventListener("click", () => run(async () => {
            if (!confirm("Decline this application?")) return;
            await fs.collection("snow_applications").doc(a.id).update({ status: "declined", reviewedBy: currentUser.uid, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
        }));
        controls.append(quote, activate, decline); card.appendChild(controls); list.appendChild(card);
    });
}

// ============================================================
// JOB CHECKLIST V1: text tasks, notes, and progress only
// ============================================================
function checklistMessage(text) {
    document.getElementById("checklistStatus").textContent = text;
}
function initializeJobChecklist() {
    const form = document.getElementById("checklistAddForm");
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const jobId = activeProfileJobId;
        if (!jobId || !currentUser || !currentEmployee) return;
        const title = document.getElementById("checklistTitle").value.trim();
        const description = document.getElementById("checklistDescription").value.trim();
        if (!title || title.length > 120 || description.length > 1000) return;
        const button = document.getElementById("checklistAddButton");
        button.disabled = true;

        try {
            const jobSnapshot = await fs
                .collection("jobs")
                .doc(jobId)
                .get();

            if (!jobSnapshot.exists) {
                throw new Error("Job not found.");
            }

            if (jobSnapshot.data()?.scopeApproval?.approved) {
                checklistMessage(
                    "This job's scope is approved. New work requires a change request."
                );
                return;
            }
        } catch (error) {
            checklistMessage("Cannot verify job scope: " + error.message);
            return;
        } finally {
            button.disabled = false;
        }
        try {
            await fs.collection("jobs").doc(jobId).collection("checklist").add({
                title, description, status: "todo", notes: "",
                createdBy: currentUser.uid,
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
            form.reset();
            checklistMessage("Task added.");
        } catch (error) {
            checklistMessage("Could not add task: " + error.message);
        } finally { button.disabled = false; }
    });
}
function subscribeJobChecklist(jobId) {
    if (stopChecklistListener) stopChecklistListener();
    const list = document.getElementById("checklistItems");
    list.replaceChildren();
    document.getElementById("checklistAddForm").reset();
    checklistMessage("Loading checklist...");
    stopChecklistListener = fs.collection("jobs").doc(jobId).collection("checklist")
        .orderBy("createdAt", "asc").onSnapshot(snapshot => {
            if (activeProfileJobId !== jobId) return;
            list.replaceChildren();
            checklistMessage(snapshot.size + " task(s) in this job.");
            if (snapshot.empty) {
                const empty = document.createElement("p");
                empty.textContent = "No tasks yet. Add the agreed work above.";
                list.appendChild(empty);
            }
            snapshot.forEach(doc => {
                const task = doc.data();
                const card = document.createElement("article");
                card.className = "business-record-card";
                card.style.padding = "12px";
                const title = document.createElement("strong");
                title.textContent = task.title || "Untitled task";
                const description = document.createElement("p");
                description.textContent = task.description || "No instructions.";
                const statusLabel = document.createElement("label");
                statusLabel.textContent = "Status";
                const status = document.createElement("select");
                [["todo", "To do"], ["in-progress", "In progress"], ["blocked", "Blocked"], ["completed", "Completed"]]
                    .forEach(([value, label]) => status.add(new Option(label, value)));
                status.value = ["todo", "in-progress", "blocked", "completed"].includes(task.status) ? task.status : "todo";
                statusLabel.appendChild(status);
                const notesLabel = document.createElement("label");
                notesLabel.textContent = "Work notes / reason blocked";
                const notes = document.createElement("textarea");
                notes.rows = 2;
                notes.maxLength = 1000;
                notes.value = task.notes || "";
                notesLabel.appendChild(notes);
                const save = document.createElement("button");
                save.type = "button";
                save.className = "btn-secondary checklist-save-button";
                save.textContent = "Save Progress";
                save.addEventListener("click", async () => {
                    if (activeProfileJobId !== jobId) return;
                    const value = status.value;
                    const note = notes.value.trim();
                    if (value === "blocked" && !note) {
                        checklistMessage("Add a note explaining why this task is blocked.");
                        return;
                    }
                    save.disabled = true;
                    try {
                        const update = {
                            status: value, notes: note,
                            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                            updatedBy: currentUser.uid,
                            completedAt: value === "completed" ? firebase.firestore.FieldValue.serverTimestamp() : null,
                            completedBy: value === "completed" ? currentUser.uid : null
                        };
                        await fs.collection("jobs").doc(jobId).collection("checklist").doc(doc.id).update(update);
                        checklistMessage("Progress saved.");
                    } catch (error) { checklistMessage("Save failed: " + error.message); }
                    finally { save.disabled = false; }
                });
                // ==============================================
                // LOCAL BEFORE / AFTER PHOTO PREVIEW
                // ==============================================

                const photoSection = document.createElement("div");
                photoSection.className = "checklist-photos";

                const photoHeading = document.createElement("h4");
                photoHeading.textContent = "Before & After Photos";

                photoSection.appendChild(photoHeading);

                function createPhotoPicker(labelText) {

                    const wrapper = document.createElement("div");
                    wrapper.className = "photo-picker photo-picker-upgraded";

                    const heading = document.createElement("strong");
                    heading.textContent = labelText;

                    const input = document.createElement("input");
                    input.type = "file";
                    input.accept = "image/*";
                    input.className = "photo-file-input";
                    input.setAttribute("aria-label", "Choose " + labelText);

                    const chooseButton = document.createElement("button");
                    chooseButton.type = "button";
                    chooseButton.className = "btn-secondary photo-select-btn";
                    chooseButton.textContent = "🖼️ Choose " + labelText;

                    const indicator = document.createElement("p");
                    indicator.className = "photo-selected-indicator";
                    indicator.textContent = "No photo selected";

                    const preview = document.createElement("img");
                    preview.hidden = true;
                    preview.alt = labelText + " preview";
                    preview.className = "photo-preview";

                    chooseButton.addEventListener("click", () => {
                        input.click();
                    });

                    let previewURL = null;

                    input.addEventListener("change", () => {

                        const file = input.files?.[0];

                        if (!file) return;

                        if (!file.type.startsWith("image/")) {
                            checklistMessage("Please select an image.");
                            input.value = "";
                            return;
                        }

                        if (file.size > 15 * 1024 * 1024) {
                            checklistMessage("Please choose an image smaller than 15 MB.");
                            input.value = "";
                            return;
                        }

                        if (previewURL) {
                            URL.revokeObjectURL(previewURL);
                        }

                        previewURL = URL.createObjectURL(file);

                        preview.src = previewURL;
                        preview.hidden = false;

                        indicator.textContent = "✓ Photo Selected";
                        indicator.classList.add("selected");

                        chooseButton.textContent = "🔄 Replace " + labelText;

                        checklistMessage(labelText + " ready for preview.");
                    });

                    wrapper.append(
                        heading,
                        input,
                        chooseButton,
                        indicator,
                        preview
                    );

                    return wrapper;
                }

                photoSection.appendChild(
                    createPhotoPicker("Before Photo")
                );

                photoSection.appendChild(
                    createPhotoPicker("After Photo")
                );
                card.append(
                    title,
                    description,
                    statusLabel,
                    notesLabel,
                    photoSection,
                    save
                );
                list.appendChild(card);
            });
        }, error => { if (activeProfileJobId === jobId) checklistMessage("Cannot load checklist: " + error.message); });
}

// =====================================================
// GRUNTWORKCO JOB COMPLETION REPORTS
// =====================================================

function showJobReportStatus(message) {
    document.getElementById("jobReportStatus").textContent =
        message;
}

document.getElementById("generateJobReport")
    .addEventListener("click", async () => {

        const jobId = activeProfileJobId;

        if (!jobId || !currentUser || !currentEmployee) {
            showJobReportStatus("Open a job first.");
            return;
        }

        const job = jobs.find(j => j.id === jobId);

        if (!job) return;

        const customer = customers.find(
            c => c.id === job.customerId
        );

        showJobReportStatus("Generating report...");

        try {

            const snapshot = await fs
                .collection("jobs")
                .doc(jobId)
                .collection("checklist")
                .get();

            const tasks = snapshot.docs.map(doc => doc.data());

            const completed = tasks.filter(
                task => task.status === "completed"
            );

            const unfinished = tasks.filter(
                task => task.status !== "completed"
            );

            const firstName =
                customer?.name?.trim().split(/\s+/)[0] ||
                "there";

            let message =
                `Hey ${firstName}! This is ${getMessagingEmployeeName()} with GruntWorkCo.\n\n`;

            message +=
                `Here's the current progress on your ${job.service || "service"} job.\n\n`;

            message += "Completed work:\n";

            if (completed.length) {
                completed.forEach(task => {
                    message += `• ${task.title}\n`;
                });
            } else {
                message += "• No tasks marked complete yet.\n";
            }

            if (unfinished.length) {

                message += "\nRemaining work:\n";

                unfinished.forEach(task => {
                    message +=
                        `• ${task.title} (${task.status || "todo"})`;

                    if (task.notes) {
                        message += `: ${task.notes}`;
                    }

                    message += "\n";
                });
            }

            message +=
                "\nI can share the before-and-after photos from my phone for your review.";

            message +=
                "\n\nThanks again for choosing GruntWorkCo!";

            document.getElementById("jobReportText").value =
                message;

            showJobReportStatus("Report generated. Review before sending.");

        } catch (error) {

            console.error(error);

            showJobReportStatus(
                "Unable to generate report: " + error.message
            );
        }

    });


// =====================================================
// COPY MESSAGE
// =====================================================

document.getElementById("copyJobReport")
    .addEventListener("click", async () => {

        const message =
            document.getElementById("jobReportText").value;

        if (!message.trim()) {
            showJobReportStatus("Generate or enter a message first.");
            return;
        }

        try {

            await navigator.clipboard.writeText(message);

            showJobReportStatus(
                "Message copied! You can paste it into Messages."
            );

        } catch (error) {

            showJobReportStatus(
                "Automatic copying failed. Select and copy the text manually."
            );

        }

    });


// =====================================================
// OPEN CUSTOMER TEXT MESSAGES
// =====================================================

document.getElementById("textJobCustomer")
    .addEventListener("click", () => {

        const job = jobs.find(
            j => j.id === activeProfileJobId
        );

        if (!job) return;

        const customer = customers.find(
            c => c.id === job.customerId
        );

        const phone = String(customer?.phone || "")
            .replace(/[^\d+]/g, "");

        if (!/^\+?\d{10,15}$/.test(phone)) {
            showJobReportStatus(
                "This customer needs a valid phone number."
            );
            return;
        }

        window.location.href = `sms:${phone}`;

    });

// =========================================
// MOBILE NAVIGATION
// =========================================

(function initializeMobileNavigation() {

    const nav = document.querySelector(".mobile-nav");
    const moreButton = document.getElementById("mobileMoreButton");
    const moreMenu = document.getElementById("mobileMoreMenu");

    if (!nav || !moreButton || !moreMenu) return;

    function closeMore() {
        moreMenu.hidden = true;
        moreButton.setAttribute("aria-expanded", "false");
    }
    document.getElementById("gwcCloseMore")?.addEventListener("click", () => {closeMore();moreButton.focus();});

    function updateMobileNavigation() {

        const hash = window.location.hash || "#overview";
        moreMenu.querySelectorAll("a[href]").forEach(link => {
            const active=link.getAttribute("href")===hash;
            link.classList.toggle("active",active);
            if(active)link.setAttribute("aria-current","page");else link.removeAttribute("aria-current");
        });

        const moreSections = [
            "#businessStats",
            "#leads",
            "#quotes",
            "#snowApplications",
            "#snowRoutes"
        ];

        nav.querySelectorAll(".mobile-nav-link").forEach(link => {

            const target = link.getAttribute("href");

            const active = target
                ? target === hash
                : moreSections.includes(hash);

            link.classList.toggle("active", active);

            if (active) {
                link.setAttribute("aria-current", "location");
            } else {
                link.removeAttribute("aria-current");
            }
        });
    }

    moreButton.addEventListener("click", () => {

        const opening = moreMenu.hidden;

        moreMenu.hidden = !opening;

        moreButton.setAttribute(
            "aria-expanded",
            String(opening)
        );
        if(opening) moreMenu.querySelector("a")?.focus();
    });

    document.querySelectorAll(
        ".mobile-nav a, .mobile-more-menu a"
    ).forEach(link => {

        link.addEventListener("click", () => {
            closeMore();
            setTimeout(updateMobileNavigation, 0);
        });
    });

    document.addEventListener("click", event => {

        if (
            !moreMenu.hidden &&
            !moreMenu.contains(event.target) &&
            !moreButton.contains(event.target)
        ) {
            closeMore();
        }
    });

    document.addEventListener("keydown", event => {

        if (event.key === "Escape") {
            closeMore();
        }
    });

    window.addEventListener("hashchange", updateMobileNavigation);

    updateMobileNavigation();

})();

// =========================================
// UPGRADE 5: MOBILE CUSTOMER COMMUNICATION
// =========================================

function getActiveJobCustomerPhone() {

    const job = jobs.find(
        j => j.id === activeProfileJobId
    );

    if (!job) return null;

    const customer = customers.find(
        c => c.id === job.customerId
    );

    const phone = String(customer?.phone || "")
        .replace(/[^\d+]/g, "");

    return /^\+?\d{10,15}$/.test(phone) ? phone : null;
}

// COPY MESSAGE AND OPEN TEXT APP

document.getElementById("copyAndTextCustomer")
    .addEventListener("click", async () => {

        const message = document.getElementById("jobReportText").value.trim();
        const phone = getActiveJobCustomerPhone();

        if (!message) {
            showJobReportStatus("Generate or write a message first.");
            return;
        }

        if (!phone) {
            showJobReportStatus("Customer phone number is missing or invalid.");
            return;
        }

        try {
            await navigator.clipboard.writeText(message);

            showJobReportStatus("Message copied. Opening Messages...");

            window.location.href = `sms:${phone}`;

        } catch (error) {
            showJobReportStatus(
                "Couldn't copy the message. Use Copy Message instead."
            );
        }
    });

// CALL CUSTOMER

document.getElementById("callJobCustomer")
    .addEventListener("click", () => {

        const phone = getActiveJobCustomerPhone();

        if (!phone) {
            showJobReportStatus("Customer phone number is missing or invalid.");
            return;
        }

        window.location.href = `tel:${phone}`;
    });

    // =========================================
// JOB SCOPE APPROVAL
// =========================================

async function loadJobScopeApproval(jobId) {

    const status = document.getElementById("scopeApprovalStatus");
    const details = document.getElementById("scopeApprovalDetails");
    const button = document.getElementById("approveJobScope");

    status.textContent = "Loading approval...";
    details.replaceChildren();

    try {

        const snapshot = await fs.collection("jobs").doc(jobId).get();

        if (activeProfileJobId !== jobId) return;

        const approval = snapshot.data()?.scopeApproval;

        if (approval?.approved) {
            document.getElementById("checklistAddForm").hidden = true;
            status.textContent = "✅ Customer approval recorded";
            button.hidden = true;

            const price = document.createElement("p");
            price.textContent =
                "Agreed price: $" +
                Number(approval.agreedPrice || 0).toFixed(2);

            const count = document.createElement("p");
            count.textContent =
                "Approved tasks: " +
                (approval.tasks?.length || 0);

            const list = document.createElement("ul");

            (approval.tasks || []).forEach(task => {
                const item = document.createElement("li");
                item.textContent = task.title + (
                    task.description ? ": " + task.description : ""
                );
                list.appendChild(item);
            });

            const method = document.createElement("p");
            method.textContent =
                "Approval method: " +
                (approval.approvalMethod || "Not recorded");

            details.append(price, method, count, list);

        } else {
            document.getElementById("checklistAddForm").hidden = false;
            status.textContent = "⏳ Customer approval not recorded";
            button.hidden = false;

        }

    } catch (error) {

        status.textContent = "Unable to load approval: " + error.message;

    }
}

document.getElementById("approveJobScope")
    .addEventListener("click", async () => {

        const jobId = activeProfileJobId;

        if (!jobId || !currentUser || !currentEmployee) return;

        const jobRef = fs.collection("jobs").doc(jobId);
        const button = document.getElementById("approveJobScope");

        button.disabled = true;

        try {

            const jobSnapshot = await jobRef.get();

            if (!jobSnapshot.exists) {
                throw new Error("Job not found.");
            }

            if (jobSnapshot.data().scopeApproval?.approved) {
                throw new Error("Scope approval already recorded.");
            }

            const taskSnapshot = await jobRef
                .collection("checklist")
                .get();

            const tasks = taskSnapshot.docs.map(doc => ({
                id: doc.id,
                title: doc.data().title || "",
                description: doc.data().description || ""
            }));

            if (!tasks.length) {
                throw new Error("Add checklist tasks before approval.");
            }
            const approvalMethod =
                document.getElementById("scopeApprovalMethod").value;
            const price = Number(jobSnapshot.data().price);

            if (!Number.isFinite(price) || price < 0) {
                throw new Error("Set a valid job price first.");
            }

            const confirmed = confirm(
                "Has the customer agreed to these " +
                tasks.length +
                " checklist items and the $" +
                price.toFixed(2) +
                " price? Only confirm if they actually agreed."
            );

            if (!confirmed) return;

            await fs.runTransaction(async transaction => {

                const latest = await transaction.get(jobRef);

                if (!latest.exists) {
                    throw new Error("Job no longer exists.");
                }

                if (latest.data().scopeApproval?.approved) {
                    throw new Error("Scope already approved.");
                }

                transaction.update(jobRef, {
                    scopeApproval: {
                        approved: true,
                        agreedPrice: price,
                        tasks,
                        approvalMethod: approvalMethod,
                        recordedBy: currentUser.uid,
                        recordedAt:
                            firebase.firestore.FieldValue.serverTimestamp()
                    }
                });

            });

            await loadJobScopeApproval(jobId);

        } catch (error) {

            alert("Approval failed: " + error.message);

        } finally {

            button.disabled = false;

        }

    });
    // =========================================
// JOB PAYMENT TRACKING
// =========================================

async function loadJobPaymentSummary(jobId) {

    const summary = document.getElementById("jobPaymentSummary");

    summary.textContent = "Loading...";

    try {

        const snapshot = await fs.collection("jobs").doc(jobId).get();

        if (activeProfileJobId !== jobId) return;

        if (!snapshot.exists) {
            throw new Error("Job not found.");
        }

        const job = snapshot.data();

        const price = Number(job.price || 0);
        const received = Number(job.paymentReceived || 0);

        // Reconcile against immutable payment entries, without changing money fields.
        const ledgerSnapshot = await fs.collection("jobs").doc(jobId).collection("payments").get();
        if (activeProfileJobId !== jobId) return;
        const ledgerCents = ledgerSnapshot.docs.reduce((sum, entry) => {
            const cents = entry.data().amountCents;
            return sum + (Number.isSafeInteger(cents) && cents > 0 ? cents : 0);
        }, 0);
        const corrections = await fs.collection("jobs").doc(jobId).collection("paymentCorrections").get();
        if (activeProfileJobId !== jobId) return;
        const approvedCents = corrections.docs.reduce((sum, d) => sum + (d.data().status === "approved" ? d.data().amountCents : 0), 0);
        const recordedCents = Math.round(received * 100);
        const ledgerWarning = ledgerCents + approvedCents === recordedCents
            ? " | Ledger verified"
            : " | WARNING: ledger mismatch (net $" + ((ledgerCents + approvedCents) / 100).toFixed(2) + ")";
        const balance = Math.max(0, price - received);

        summary.textContent =
            "Job Total: $" + price.toFixed(2) +
            " | Received: $" + received.toFixed(2) +
            " | Remaining: $" + balance.toFixed(2) + ledgerWarning;

    } catch (error) {

        summary.textContent =
            "Unable to load payment information: " + error.message;

    }
}
let paymentSubmissionInProgress = false;
document.getElementById("recordJobPayment")
    .addEventListener("click", async () => {

        const jobId = activeProfileJobId;
        if (paymentSubmissionInProgress) return;
        if (!jobId || !currentUser || !currentEmployee) return;

        const amount = Number(
            document.getElementById("paymentAmount").value
        );

        const method = document.getElementById("paymentMethod").value;

        const status = document.getElementById("paymentRecordStatus");

        if (!Number.isFinite(amount) || amount <= 0) {
            status.textContent = "Enter a valid payment amount.";
            return;
        }

        const cents = Math.round(amount * 100);

        if (!Number.isSafeInteger(cents) || cents <= 0) {
            status.textContent = "Enter a valid payment amount.";
            return;
        }

        if (!confirm(
            "Have you verified receiving $" +
            (cents / 100).toFixed(2) +
            " through " + method + "?"
        )) return;

        const button = document.getElementById("recordJobPayment");

        paymentSubmissionInProgress = true;
        button.disabled = true;
        button.textContent = "Recording Payment...";

        try {

            const jobRef = fs.collection("jobs").doc(jobId);

            // Verify existing payment history.
            const [jobSnapshot, paymentSnapshot] = await Promise.all([
                jobRef.get(),
                jobRef.collection("payments").get()
            ]);

            if (!jobSnapshot.exists) {
                throw new Error("Job not found.");
            }

            const job = jobSnapshot.data();

            const recordedCents = Math.round(
                Number(job.paymentReceived || 0) * 100
            );

            const ledgerCents = paymentSnapshot.docs.reduce(
                (total, doc) => {
                    const payment = doc.data();

                    if (
                        !Number.isSafeInteger(payment.amountCents) ||
                        payment.amountCents <= 0
                    ) {
                        throw new Error(
                            "Invalid payment history entry detected."
                        );
                    }

                    return total + payment.amountCents;
                },
                0
            );

              const correctionsSnapshot = await jobRef.collection("paymentCorrections").get();
              const adjustmentCents = correctionsSnapshot.docs.reduce((sum, d) =>
                  sum + (d.data().status === "approved" ? d.data().amountCents : 0), 0);
              if (
                  !Number.isSafeInteger(recordedCents) ||
                  recordedCents !== ledgerCents + adjustmentCents
              ) {
                throw new Error(
                    "Payment blocked: Job balance and payment " +
                    "history do not match. Review the records first."
                );
            }

            const paymentRef = jobRef
                .collection("payments")
                .doc();
            const paymentId = paymentRef.id;
            await fs.runTransaction(async transaction => {

                const snapshot = await transaction.get(jobRef);

                if (!snapshot.exists) {
                    throw new Error("Job not found.");
                }

                const job = snapshot.data();

                const priceCents = Math.round(
                    Number(job.price || 0) * 100
                );

                const receivedCents = Math.round(
                    Number(job.paymentReceived || 0) * 100
                );

                if (!Number.isSafeInteger(priceCents) ||
                    !Number.isSafeInteger(receivedCents)) {
                    throw new Error("Invalid stored payment amounts.");
                }

                if (receivedCents !== ledgerCents + adjustmentCents) throw new Error("Balance changed. Reload and retry.");
                const newReceived = receivedCents + cents;

                if (newReceived > priceCents) {
                    throw new Error(
                        "Payment exceeds the job balance."
                    );
                }
    
                transaction.set(paymentRef, {
                    paymentId,
                    amountCents: cents,
                    method: method,
                    status: "received",
                    recordedBy: currentUser.uid,
                    recordedAt:
                        firebase.firestore.FieldValue.serverTimestamp()
                });
                transaction.update(jobRef, {
                    lastPaymentId: paymentId,
                    paymentReceived: newReceived / 100,
                    paymentReceivedCents: newReceived,
                    paymentStatus:
                        newReceived >= priceCents ? "paid" : "partial",
                    lastPaymentMethod: method,
                    lastPaymentAmount: cents / 100,
                    lastPaymentAt:
                        firebase.firestore.FieldValue.serverTimestamp(),
                    lastPaymentRecordedBy: currentUser.uid
                });

            });

            status.textContent = "✅ Payment recorded.";

            document.getElementById("paymentAmount").value = "";

            await loadJobPaymentSummary(jobId);
            await loadJobPaymentHistory(jobId);
        } catch (error) {

            status.textContent =
                "Payment recording failed: " + error.message;

        } finally {

            paymentSubmissionInProgress = false;

            button.disabled = false;

            button.textContent = "Record Received Payment";
        }

    });
    // =========================================
// JOB PAYMENT HISTORY
// =========================================

async function loadJobPaymentHistory(jobId) {

    const container = document.getElementById(
        "jobPaymentHistory"
    );

    container.textContent = "Loading payments...";

    try {

        const snapshot = await fs
            .collection("jobs")
            .doc(jobId)
            .collection("payments")
            .get();

        if (activeProfileJobId !== jobId) return;

        container.replaceChildren();

        if (snapshot.empty) {
            container.textContent =
                "No individual payments recorded yet.";
            return;
        }

        const payments = snapshot.docs
            .map(doc => ({
                id: doc.id,
                ...doc.data()
            }))
            .sort((a, b) =>
                (b.recordedAt?.toMillis?.() || 0) -
                (a.recordedAt?.toMillis?.() || 0)
            );

        payments.forEach(payment => {

            const card = document.createElement("div");
            card.className = "payment-history-card";

            const amount = document.createElement("strong");

            amount.textContent =
                "$" +
                (Number(payment.amountCents || 0) / 100)
                    .toFixed(2);

            const details = document.createElement("p");

            const date = payment.recordedAt?.toDate
                ? payment.recordedAt.toDate()
                    .toLocaleDateString()
                : "Date pending";

            details.textContent =
                payment.method + " • " +
                date + " • " +
                payment.status;

            card.append(amount, details);
            container.appendChild(card);

        });

    } catch (error) {

        container.textContent =
            "Unable to load payment history: " +
            error.message;

    }
}
// =========================================
// GRUNTWORKCO CHANGE REQUESTS
// =========================================

function changeRequestMessage(message) {
    document.getElementById("changeRequestStatus")
        .textContent = message;
}

document.getElementById("changeRequestForm")
    .addEventListener("submit", async event => {

        event.preventDefault();

        const jobId = activeProfileJobId;

        if (!jobId || !currentUser || !currentEmployee) {
            changeRequestMessage("Open a job first.");
            return;
        }

        const title = document.getElementById(
            "changeRequestTitle"
        ).value.trim();

        const description = document.getElementById(
            "changeRequestDescription"
        ).value.trim();

        const rawPrice = document.getElementById(
            "changeRequestPrice"
        ).value;

        const price = Number(rawPrice);

        if (
            !title ||
            rawPrice === "" ||
            !Number.isFinite(price) ||
            price < 0 ||
            price > 10000 ||
            !Number.isInteger(price * 100)
        ) {
            changeRequestMessage("Enter valid work and pricing.");
            return;
        }

        const button = event.submitter;
        if (button) button.disabled = true;

        try {

            await fs.collection("jobs")
                .doc(jobId)
                .collection("changeRequests")
                .add({
                    title,
                    description,
                    priceCents: Math.round(price * 100),
                    status: "pending",
                    createdBy: currentUser.uid,
                    createdAt:
                        firebase.firestore.FieldValue.serverTimestamp()
                });

            event.target.reset();

            changeRequestMessage("Change request saved.");

            await loadJobChangeRequests(jobId);

        } catch (error) {

            changeRequestMessage(
                "Unable to save: " + error.message
            );

        } finally {
            if (button) button.disabled = false;
        }
    });


async function loadJobChangeRequests(jobId) {

    const container = document.getElementById(
        "changeRequestList"
    );

    container.textContent = "Loading change requests...";

    try {

        const snapshot = await fs.collection("jobs")
            .doc(jobId)
            .collection("changeRequests")
            .get();

        if (activeProfileJobId !== jobId) return;

        container.replaceChildren();

        if (snapshot.empty) {
            container.textContent =
                "No additional work requests.";
            return;
        }

        snapshot.forEach(doc => {

            const request = doc.data();

            const card = document.createElement("div");
            card.className = "payment-history-card";

            const title = document.createElement("strong");
            title.textContent = request.title;

            const description = document.createElement("p");
            description.textContent =
                request.description || "No description.";

            const price = document.createElement("p");
            price.textContent =
                "Additional price: $" +
                (request.priceCents / 100).toFixed(2);

            const status = document.createElement("p");
            status.textContent =
                "Status: " + request.status;

            card.append(title, description, price, status);
            if (request.status === "pending") {
                const method = document.createElement("select");
                [["text", "Text"], ["phone", "Phone"], ["email", "Email"], ["in-person", "In person"]].forEach(([v,t]) => method.add(new Option(t,v)));
                const approve = document.createElement("button"); approve.type = "button"; approve.className = "gwc-action-btn"; approve.textContent = "Record customer approval";
                const decline = document.createElement("button"); decline.type = "button"; decline.className = "gwc-action-btn gwc-action-secondary"; decline.textContent = "Decline request";
                const save = async (decision) => {
                    if (!confirm("Confirm the customer has actually " + (decision === "approved" ? "approved" : "declined") + " this change?")) return;
                    approve.disabled = decline.disabled = true;
                    try {
                        await fs.collection("jobs").doc(jobId).collection("changeRequests").doc(doc.id).update({
                            status: decision, approvalMethod: method.value,
                            decidedBy: currentUser.uid,
                            decidedAt: firebase.firestore.FieldValue.serverTimestamp()
                        });
                        await loadJobChangeRequests(jobId);
                    } catch(e) { alert("Could not record decision: " + e.message); approve.disabled = decline.disabled = false; }
                };
                approve.addEventListener("click", () => save("approved"));
                decline.addEventListener("click", () => save("declined"));
                card.append(method, approve, decline);
            } else if (request.decidedAt) {
                const audit = document.createElement("p");
                audit.textContent = "Recorded via " + (request.approvalMethod || "unknown") + " on " + (request.decidedAt.toDate?.().toLocaleString() || "pending timestamp");
                card.append(audit);
            }
            container.appendChild(card);
        });

    } catch (error) {

        container.textContent =
            "Unable to load requests: " + error.message;
    }
}
// Round 5/6: shared, editable SMS composer (never sends automatically).
function gwcMessageButton(record, kind, estimate) {
    const b = document.createElement("button"); b.type = "button";
    b.textContent = "Message customer"; b.className = "gwc-action-btn";
    b.addEventListener("click", () => {
        const name = record.name || "there";
        const price = record.approvedPrice ?? estimate;
        const quote = price !== null && price !== undefined && price !== "" && Number.isFinite(Number(price)) ? "$" + Number(price).toFixed(2) : "a price after property review";
        document.getElementById("gwcMessagePhone").value = record.phone || "";
        document.getElementById("gwcMessageBody").value = kind === "snow"
            ? `Hey ${name}! This is ${getMessagingEmployeeName()} with GruntWorkCo. Thanks for applying for our snow route! Your proposed rate is ${quote} per visit, subject to confirming the property and service details. Would you like to move forward?`
            : `Hi ${name}, this is ${getMessagingEmployeeName()} with GruntWorkCo. Just checking in. Please let me know if you have any questions.`;
        document.getElementById("gwcMessageDialog").hidden = false;
    });
    return b;
}
function gwcSmsLink(phone, body) {
    const cleaned = phone.replace(/[^\d+]/g, "");
    return "sms:" + encodeURIComponent(cleaned) + "?body=" + encodeURIComponent(body);
}
document.getElementById("gwcMessageClose")?.addEventListener("click", () => document.getElementById("gwcMessageDialog").hidden = true);
document.getElementById("gwcMessageCopy")?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(document.getElementById("gwcMessageBody").value); alert("Message copied."); }
    catch(e) { alert("Copy unavailable; select and copy the message manually."); }
});
document.getElementById("gwcMessageOpen")?.addEventListener("click", () => {
    const phone = document.getElementById("gwcMessagePhone").value;
    if (!phone.trim()) { alert("Add a phone number first."); return; }
    window.location.href = gwcSmsLink(phone, document.getElementById("gwcMessageBody").value);
});
// Payment correction requests are audit-only; no balance change occurs here.
document.getElementById("gwcCorrectionForm")?.addEventListener("submit", async e => {
    e.preventDefault();
    const jobId = activeProfileJobId;
    if (!jobId) return;
    const amount = Number(document.getElementById("gwcCorrectionAmount").value);
    const reason = document.getElementById("gwcCorrectionReason").value.trim();
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 10000 || !reason) return;
    const button = e.submitter; button.disabled = true;
    try {
        await fs.collection("jobs").doc(jobId).collection("paymentCorrections").add({
            amountCents: Math.round(amount * 100), reason, status: "review-needed",
            recordedBy: currentUser.uid, recordedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        e.target.reset(); document.getElementById("gwcCorrectionStatus").textContent = "Correction request logged. Balance unchanged.";
        await loadJobPaymentCorrections(jobId);
    } catch(err) { document.getElementById("gwcCorrectionStatus").textContent = err.message; }
    finally { button.disabled = false; }
});
// =========================================
// GRUNTWORKCO MESSAGE TEMPLATES
// DYNAMIC EMPLOYEE NAMES
// =========================================

function getMessagingEmployeeName() {

    const fullName =
        currentEmployee?.name?.trim() || "GruntWorkCo";

    return fullName.split(/\s+/)[0];
}

const gwcMessageTemplates = {

    snowQuote: (name) =>
        `Hey! This is ${name} with GruntWorkCo. ` +
        `Thanks for applying for our snow route! ` +
        `I have your quote ready. Let me know if ` +
        `you'd like to move forward!`,

    snowScheduled: (name) =>
        `Hey! This is ${name} with GruntWorkCo! ❄️ ` +
        `I'm monitoring the snowfall and planning ` +
        `to begin snow removal service today. ` +
        `I'll keep you updated if the schedule changes.`,

    snowComplete: (name) =>
        `Hey! This is ${name} with GruntWorkCo! ❄️ ` +
        `Your snow removal service has been completed. ` +
        `Thanks for choosing GruntWorkCo!`,

    quote: (name) =>
        `Hey! This is ${name} with GruntWorkCo. ` +
        `Your quote is ready! Let me know if you'd ` +
        `like to move forward with the service.`,

    followup: (name) =>
        `Hey! This is ${name} with GruntWorkCo. ` +
        `Just checking in to see if you have any ` +
        `questions about our services!`,

    schedule: (name) =>
        `Hey! This is ${name} with GruntWorkCo. ` +
        `I'm reaching out to schedule your service. ` +
        `What day and time works best for you?`,

    completed: (name) =>
        `Hey! This is ${name} with GruntWorkCo. ` +
        `Your scheduled service has been completed! ` +
        `Thanks again for choosing GruntWorkCo.`,

    approval: (name) =>
        `Hey! This is ${name} with GruntWorkCo. Please review the proposed scope and price for your job. Reply with your approval or any questions before we begin. Thank you!`,

    changeApproval: (name) =>
        `Hey! This is ${name} with GruntWorkCo. We have an additional-work proposal for your job. Please review the description and price and reply whether you approve before any extra work begins. Thank you!`,

    payment: (name) =>
        `Hey! This is ${name} with GruntWorkCo. ` +
        `Just a friendly reminder about the ` +
        `outstanding payment for your completed service. ` +
        `Please let me know if you need payment details. ` +
        `Thank you!`
};

document.getElementById("gwcMessageTemplate")
    ?.addEventListener("change", event => {

        const template =
            gwcMessageTemplates[event.target.value];

        if (!template) return;

        const messageBox =
            document.getElementById("gwcMessageBody");

        if (
            messageBox.value.trim() &&
            !confirm(
                "Replace your current message with this template?"
            )
        ) {
            event.target.value = "";
            return;
        }

        const employeeName = getMessagingEmployeeName();

        messageBox.value = template(employeeName);
    });
// PAYMENT CORRECTION REVIEW: original entries remain immutable.
async function loadJobPaymentCorrections(jobId) {
    const list = document.getElementById("gwcCorrectionList");
    if (!list) return;
    list.textContent = "Loading correction requests...";
    try {
        const snap = await fs.collection("jobs").doc(jobId).collection("paymentCorrections").get();
        if (activeProfileJobId !== jobId) return;
        list.replaceChildren();
        if (snap.empty) { list.textContent = "No correction requests."; return; }
        for (const doc of snap.docs) {
            const item = doc.data();
            const card = document.createElement("article"); card.className = "payment-history-card";
            const label = document.createElement("strong");
            label.textContent = (item.amountCents / 100).toFixed(2) + " USD | " + item.status;
            const reason = document.createElement("p"); reason.textContent = item.reason;
            card.append(label, reason);
            if (item.status === "review-needed") {
                const yes = document.createElement("button"); yes.type = "button"; yes.className = "gwc-action-btn"; yes.textContent = "Approve adjustment";
                const no = document.createElement("button"); no.type = "button"; no.className = "gwc-action-btn gwc-action-secondary"; no.textContent = "Reject";
                const decide = async decision => {
                    if (!confirm(decision === "approved" ? "Apply this correction to the job balance? Verify the underlying payment first." : "Reject this correction request?")) return;
                    yes.disabled = no.disabled = true;
                    try {
                        const jobRef = fs.collection("jobs").doc(jobId);
                        const correctionRef = jobRef.collection("paymentCorrections").doc(doc.id);
                        await fs.runTransaction(async tx => {
                            const [jobSnap, correctionSnap] = await Promise.all([tx.get(jobRef), tx.get(correctionRef)]);
                            if (!jobSnap.exists || !correctionSnap.exists || correctionSnap.data().status !== "review-needed") throw new Error("Request already handled.");
                            const job = jobSnap.data(); const correction = correctionSnap.data();
                            const oldCents = Math.round(Number(job.paymentReceived || 0) * 100);
                            const priceCents = Math.round(Number(job.price || 0) * 100);
                            const nextCents = oldCents + (decision === "approved" ? correction.amountCents : 0);
                            if (!Number.isSafeInteger(nextCents) || nextCents < 0 || nextCents > priceCents) throw new Error("Correction would make the balance invalid.");
                            tx.update(correctionRef, {
                                status: decision, decidedBy: currentUser.uid,
                                decidedAt: firebase.firestore.FieldValue.serverTimestamp()
                            });
                            if (decision === "approved") tx.update(jobRef, {
                                lastCorrectionId: doc.id, paymentReceivedCents: nextCents,
                                paymentReceived: nextCents / 100,
                                paymentStatus: nextCents === 0 ? "unpaid" : nextCents === priceCents ? "paid" : "partial"
                            });
                        });
                        await Promise.all([loadJobPaymentCorrections(jobId), loadJobPaymentSummary(jobId), loadJobPaymentHistory(jobId)]);
                    } catch (error) { alert("Correction failed: " + error.message); yes.disabled = no.disabled = false; }
                };
                yes.addEventListener("click", () => decide("approved"));
                no.addEventListener("click", () => decide("rejected"));
                card.append(yes, no);
            }
            list.appendChild(card);
        }
    } catch(error) { list.textContent = "Could not load corrections: " + error.message; }
}

// Round 10: live message length and phone format guidance.
(function setupMessageReview() {
    const body = document.getElementById("gwcMessageBody");
    const phone = document.getElementById("gwcMessagePhone");
    const hint = document.getElementById("gwcMessageLength");
    if (!body || !hint) return;
    function refresh() {
        const count = [...body.value].length;
        const digits = (phone?.value || "").replace(/\D/g, "");
        const phoneNote = digits.length === 0 ? "No phone number entered." :
            ([10, 11].includes(digits.length) ? "Check recipient before sending." : "Check phone number length.");
        hint.textContent = `${count} characters. ${phoneNote} Messages are not sent automatically.`;
    }
    body.addEventListener("input", refresh);
    phone?.addEventListener("input", refresh);
    document.getElementById("gwcMessageTemplate")?.addEventListener("change", () => setTimeout(refresh, 0));
    document.querySelectorAll("[data-gwc-message]").forEach(el => el.addEventListener("click", () => setTimeout(refresh, 0)));
    refresh();
})();

// Round 11: owner-only creation of expiring customer approval links.
async function gwcCreateApprovalLink(kind) {
    const jobId = activeProfileJobId;
    const message = document.getElementById('gwcApprovalLinkStatus');
    const button = document.getElementById(kind === 'scope' ? 'gwcGenerateScopeLink' : 'gwcGenerateChangeLink');
    if (!jobId || !currentUser) { message.textContent='Open a job first.'; return; }
    button.disabled = true;
    message.textContent = 'Preparing approval link...';
    try {
        const jobRef = fs.collection('jobs').doc(jobId);
        const jobSnap = await jobRef.get();
        if (!jobSnap.exists) throw Error('Job not found.');
        const job = jobSnap.data();
        const details = {
            jobId, kind, status:'pending',
            createdAt:firebase.firestore.FieldValue.serverTimestamp(),
            createdBy:currentUser.uid,
            expiresAt:new Date(Date.now() + 72*60*60*1000).toISOString()
        };
        if (kind === 'scope') {
            if (job.scopeApproval?.approved) throw Error('This job scope is already approved.');
            const snap = await jobRef.collection('checklist').get();
            details.tasks = snap.docs.map(d=>({id:d.id,title:d.data().title || '',description:d.data().description || ''}));
            if (!details.tasks.length) throw Error('Add checklist tasks before requesting approval.');
            details.title = job.title || 'Job scope';
            details.description = '';
            details.priceCents = Math.round(Number(job.price)*100);
        } else {
            const select = document.getElementById('gwcChangeLinkSelect');
            if (!select.value) throw Error('Select a pending change request.');
            const snap = await jobRef.collection('changeRequests').doc(select.value).get();
            if (!snap.exists || snap.data().status !== 'pending') throw Error('Change request is no longer pending.');
            details.changeId = snap.id;
            details.title = snap.data().title;
            details.description = snap.data().description || '';
            details.priceCents = snap.data().priceCents;
        }
        if (!Number.isSafeInteger(details.priceCents) || details.priceCents < 0) throw Error('Invalid price.');
        const random = new Uint8Array(32);
        crypto.getRandomValues(random);
        const token = btoa(String.fromCharCode(...random)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
        const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
        const hash = [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
        await jobRef.collection('approvalLinks').doc(hash).set(details);
        const url = new URL('/approve',window.location.origin);
        url.searchParams.set('jobId',jobId);
        url.searchParams.set('token',token);
        const link = url.toString();
        const output = document.getElementById('gwcApprovalLinkOutput');
        output.value = link;
        message.textContent = 'Link created. Copy and send it to the customer. It expires in 72 hours. Anyone with the link can decide.';
    } catch(error) { message.textContent = 'Unable to create link: ' + error.message; }
    finally { button.disabled = false; }
}
async function gwcLoadPendingChangeLinks(jobId) {
    const select = document.getElementById('gwcChangeLinkSelect');
    if (!select) return;
    select.replaceChildren(new Option('Select pending additional work',''));
    try {
        const snap = await fs.collection('jobs').doc(jobId).collection('changeRequests').get();
        if (activeProfileJobId !== jobId) return;
        snap.docs.filter(d=>d.data().status==='pending').forEach(d=>select.add(new Option(`${d.data().title} ($${(d.data().priceCents/100).toFixed(2)})`,d.id)));
    } catch(error) { document.getElementById('gwcApprovalLinkStatus').textContent = 'Unable to load change requests: '+error.message; }
}
document.getElementById('gwcGenerateScopeLink')?.addEventListener('click',()=>gwcCreateApprovalLink('scope'));
document.getElementById('gwcGenerateChangeLink')?.addEventListener('click',()=>gwcCreateApprovalLink('change'));
document.getElementById('gwcCopyApprovalLink')?.addEventListener('click',async()=>{
    const input = document.getElementById('gwcApprovalLinkOutput');
    if (!input.value) return;
    try { await navigator.clipboard.writeText(input.value); document.getElementById('gwcApprovalLinkStatus').textContent='Link copied. Send it to the intended customer.'; }
    catch { input.select(); document.getElementById('gwcApprovalLinkStatus').textContent='Select and copy the link manually.'; }
});
// =========================================
// ROUND 12: SQUARE PAYMENT LINKS
// =========================================

function gwcValidSquareLink(value) {
    try {
        const url = new URL(value);

        return (
            url.protocol === "https:" &&
            (
                url.hostname === "square.link" ||
                url.hostname.endsWith(".square.link") ||
                url.hostname === "app.squareup.com"
            )
        );
    } catch {
        return false;
    }
}

async function gwcLoadSquarePaymentLink(jobId) {

    const input = document.getElementById(
        "gwcSquarePaymentLink"
    );

    const status = document.getElementById(
        "gwcSquareLinkStatus"
    );

    if (!input || !status) return;

    input.value = "";
    status.textContent = "Loading payment link...";

    try {
        const snapshot = await fs.collection("jobs")
            .doc(jobId)
            .get();

        if (activeProfileJobId !== jobId) return;

        input.value =
            snapshot.data()?.squarePaymentLink || "";

        status.textContent = input.value
            ? "Payment link saved."
            : "No Square payment link saved.";

    } catch (error) {
        status.textContent =
            "Unable to load payment link: " +
            error.message;
    }
}

document.getElementById("gwcSaveSquareLink")
    ?.addEventListener("click", async () => {

        const jobId = activeProfileJobId;

        const input = document.getElementById(
            "gwcSquarePaymentLink"
        );

        const status = document.getElementById(
            "gwcSquareLinkStatus"
        );

        if (!jobId || !input || !status) return;

        const link = input.value.trim();

        if (!gwcValidSquareLink(link)) {
            status.textContent =
                "Enter a valid HTTPS Square payment link.";
            return;
        }

        try {
            await fs.collection("jobs")
                .doc(jobId)
                .update({
                    squarePaymentLink: link,
                    squarePaymentLinkUpdatedAt:
                        firebase.firestore.FieldValue
                            .serverTimestamp()
                });

            status.textContent =
                "✅ Square payment link saved.";

        } catch (error) {
            status.textContent =
                "Unable to save payment link: " +
                error.message;
        }
    });

document.getElementById("gwcCopySquareLink")
    ?.addEventListener("click", async () => {

        const input = document.getElementById(
            "gwcSquarePaymentLink"
        );

        const status = document.getElementById(
            "gwcSquareLinkStatus"
        );

        if (!gwcValidSquareLink(input?.value || "")) {
            status.textContent =
                "Save a valid Square payment link first.";
            return;
        }

        try {
            await navigator.clipboard.writeText(
                input.value.trim()
            );

            status.textContent =
                "✅ Payment link copied.";

        } catch {
            input.select();

            status.textContent =
                "Select and copy the link manually.";
        }
    });
    // =========================================
// ROUND 12: APPROVAL NOTIFICATIONS
// =========================================

async function gwcLoadApprovalNotifications() {

    const container = document.getElementById(
        "gwcApprovalNotificationList"
    );

    if (!container) return;

    container.textContent =
        "Checking approval activity...";

    try {

        const jobsSnapshot =
            await fs.collection("jobs").get();

        let approvedJobs = 0;
        let pendingChangeRequests = 0;
        let approvedChangeRequests = 0;

        for (const jobDoc of jobsSnapshot.docs) {

            const job = jobDoc.data();

            if (job.scopeApproval?.approved) {
                approvedJobs++;
            }

            const changes = await jobDoc.ref
                .collection("changeRequests")
                .get();

            changes.forEach(doc => {

                const change = doc.data();

                if (change.status === "pending") {
                    pendingChangeRequests++;
                }

                if (change.status === "approved") {
                    approvedChangeRequests++;
                }
            });
        }

        container.replaceChildren();

        const summary = document.createElement("p");

        summary.textContent =
            `✅ ${approvedJobs} approved job scopes | ` +
            `⏳ ${pendingChangeRequests} pending changes | ` +
            `✅ ${approvedChangeRequests} approved changes`;

        container.appendChild(summary);

    } catch (error) {

        container.textContent =
            "Unable to load approval activity: " +
            error.message;
    }
}

document.getElementById("gwcRefreshApprovals")
    ?.addEventListener(
        "click",
        gwcLoadApprovalNotifications
    );
// ============================================================
// ROUND 13: SNOW ROUTE NAVIGATION + SERVICE PROGRESS
// Uses existing snow_routes documents; no new collection or rules.
// ============================================================
let gwcRouteStops = [];
function gwcRouteStatus(stop) {
    return ["not-started", "in-progress", "completed"].includes(stop.serviceStatus)
        ? stop.serviceStatus : "not-started";
}
function gwcRouteMapsLink(address, provider) {
    const destination = encodeURIComponent(address);
    return provider === "apple"
        ? `https://maps.apple.com/?daddr=${destination}`
        : `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}
function gwcRenderRouteBoard(docs) {
    gwcRouteStops = docs.filter(isRealRecord).map(doc => ({id:doc.id,...doc.data()}))
        .filter(stop => stop.active === true)
        .sort((a,b) => Number(a.routeOrder || 9999)-Number(b.routeOrder || 9999) || a.id.localeCompare(b.id));
    gwcPaintRouteBoard();
}
function gwcPaintRouteBoard() {
    const list=document.getElementById("gwcRouteBoardList");
    const summary=document.getElementById("gwcRouteSummary");
    if(!list || !summary) return;
    list.replaceChildren();
    const key=gwcEventKey();
    const state=s=>(s.serviceEvents||{})[key]||null;
    const completed=gwcRouteStops.filter(s=>state(s)?.status==="completed").length;
    const started=gwcRouteStops.filter(s=>state(s)?.status==="in-progress").length;
    summary.textContent=key ? `${completed} of ${gwcRouteStops.length} completed for ${key} · ${started} in progress` : "Select an event date and activate it to track visits.";
      const remaining=gwcRouteStops.filter(s=>state(s)?.status!=="completed");
      const estimates=remaining.map(s=>Object.values(s.serviceEvents||{}).map(v=>{
          const a=v?.startedAt?.toMillis?.(),b=v?.completedAt?.toMillis?.();
          return v?.status==="completed"&&Number.isFinite(a)&&Number.isFinite(b)&&b>a?(b-a)/60000:null;
      }).filter(n=>n!==null&&n>=1&&n<=1440)).filter(a=>a.length).map(a=>a.reduce((x,y)=>x+y,0)/a.length);
      if(estimates.length)summary.textContent+=` · Known-time remaining stops: ~${Math.round(estimates.reduce((a,b)=>a+b,0))} min (${estimates.length}/${remaining.length} estimated; travel excluded)`;
    for(const stop of gwcRouteStops) {
        const customer=customers.find(c=>c.id===stop.customerId);
        const event=state(stop);
        const card=document.createElement("article");card.className="gwc-route-stop";
        const heading=document.createElement("h4");heading.textContent=`#${stop.routeOrder??"?"} · ${customer?.name||"Customer"}`;
        const detail=document.createElement("p");detail.textContent=`${stop.address||"No address"} · $${Number(stop.pricePerVisit||0).toFixed(2)} per visit`;
          const services=document.createElement("p");services.className="gwc-stop-services";
          const selected=[["driveway","Driveway"],["sidewalk","Sidewalk"],["walkway","Walkway"],["iceMelt","Ice melt"]].filter(([field])=>stop[field]===true).map(([,name])=>name);
          services.textContent="Services: "+(selected.length?selected.join(" · "):"Not specified. Check route setup.");
          const durations=Object.values(stop.serviceEvents||{}).map(v=>{
              const start=v?.startedAt?.toMillis?.();const end=v?.completedAt?.toMillis?.();
              return v?.status==="completed" && Number.isFinite(start) && Number.isFinite(end) && end>start ? (end-start)/60000 : null;
          }).filter(n=>n!==null && n>=1 && n<=1440);
          const average=durations.length?Math.round(durations.reduce((a,b)=>a+b,0)/durations.length):null;
          const timing=document.createElement("p");timing.className="gwc-stop-timing";
          timing.textContent=average===null?"Average stop time: No history yet":`Average stop time: ${average} min (${durations.length} recorded visit${durations.length===1?"":"s"})`;
        const label=document.createElement("label");label.textContent="Event status";
        const select=document.createElement("select");
        [["not-started","Not Started"],["in-progress","In Progress"],["completed","Completed"]].forEach(([v,t])=>select.add(new Option(t,v)));
        select.value=event?.status||"not-started";label.append(select);
        const notesLabel=document.createElement("label");notesLabel.textContent="Visit notes";
        const notes=document.createElement("textarea");notes.rows=2;notes.maxLength=1000;notes.value=event?.notes||"";notesLabel.append(notes);
        const info=document.createElement("p");info.className="gwc-event-state";
        const actions=document.createElement("div");actions.className="gwc-route-stop-actions";
        const jobId=key ? `snow_${key.replace(/-/g,"")}_${stop.id}` : "";
        const linked=jobs.find(j=>j.id===jobId || (j.snowRouteId===stop.id && j.snowEventDate===key));
        const legacy=key ? jobs.filter(j=>j.customerId===stop.customerId && j.service==="Snow Removal" && j.scheduledDate===key && j.id!==jobId) : [];
        const jobButton=document.createElement("button");jobButton.type="button";jobButton.className="btn-secondary";
        if(linked){jobButton.textContent="Open Job · Already Recorded";jobButton.addEventListener("click",()=>openJobProfile(linked.id));actions.append(jobButton);}
        else if(legacy.length){info.textContent="Possible existing job for this date. Review it in Jobs before recording another.";}
        const save=document.createElement("button");save.type="button";save.className="btn-primary";save.textContent="Save Progress";
        save.addEventListener("click",async()=>{
            if(!key || !currentUser || !event) return alert("Activate the selected snow event first.");
            if(!navigator.onLine) return alert("Reconnect before saving a visit.");
            const next=select.value;
            if(next==="completed" && !linked && legacy.length) return alert("A possible existing job was found for this customer and date. Review and link it manually before recording another.");
            if(next==="completed" && !linked && !confirm("Complete this visit and create one unpaid job for this snow event? No payment will be recorded."))return;
            save.disabled=true;
            try{
                const routeRef=fs.collection("snow_routes").doc(stop.id);
                const jobRef=fs.collection("jobs").doc(jobId);
                await fs.runTransaction(async tx=>{
                    const routeSnap=await tx.get(routeRef);
                    const jobSnap=next==="completed" ? await tx.get(jobRef) : null;
                    if(!routeSnap.exists)throw Error("Route stop missing");
                    const previous=(routeSnap.data().serviceEvents||{})[key];
                    if(!previous)throw Error("Event not activated");
                    const stamp=firebase.firestore.Timestamp.now();
                    const update={...previous,status:next,notes:notes.value.trim(),updatedAt:stamp,updatedBy:currentUser.uid};
                    if(next!=="not-started" && !update.startedAt)update.startedAt=stamp;
                    if(next==="completed" && !update.completedAt)update.completedAt=stamp;
                    if(next==="completed"){
                        if(jobSnap.exists && (jobSnap.data().snowRouteId!==stop.id || jobSnap.data().snowEventDate!==key))throw Error("Job ID conflict");
                        if(!jobSnap.exists){
                            const price=Number(routeSnap.data().pricePerVisit);
                            if(!Number.isFinite(price)||price<0||Math.round(price*100)!==price*100)throw Error("Invalid visit price");
                            tx.set(jobRef,{customerId:stop.customerId,snowRouteId:stop.id,snowEventDate:key,title:"Snow Removal Visit",service:"Snow Removal",scheduledDate:key,status:"completed",price,paymentReceived:0,paymentReceivedCents:0,paymentStatus:"unpaid",notes:notes.value.trim(),createdBy:currentUser.uid,createdAt:firebase.firestore.FieldValue.serverTimestamp()});
                        }
                        update.jobId=jobId;
                    }
                    tx.update(routeRef,{[`serviceEvents.${key}`]:update});
                });
                info.textContent="Saved. Refresh the route to view the linked job.";
            }catch(e){info.textContent="Save failed: "+e.message;}finally{save.disabled=false;}
        });
        actions.append(save);
        for(const [provider,title] of [["apple","Apple Maps"],["google","Google Maps"]]){
            const a=document.createElement("a");a.className="btn-secondary gwc-route-map";a.textContent=title;
            if(stop.address){a.href=gwcRouteMapsLink(stop.address,provider);a.target="_blank";a.rel="noopener noreferrer";}
            else a.setAttribute("aria-disabled","true");actions.append(a);
        }
        actions.append(gwcMessageButton(customer||{name:"there",phone:""},"general"));
        card.append(heading,detail,services,timing,label,notesLabel,info,actions);list.append(card);
    }
}
document.getElementById("gwcRouteRefresh")?.addEventListener("click",async()=>{
    const summary=document.getElementById("gwcRouteSummary");summary.textContent="Refreshing...";
    try { const snap=await fs.collection("snow_routes").get();gwcRenderRouteBoard(snap.docs); }
    catch(e){summary.textContent="Unable to refresh: "+e.message;}
});
document.getElementById("gwcOpenNextStop")?.addEventListener("click",()=>{
    const next=gwcRouteStops.find(s=>gwcEventState(s)?.status!=="completed" && s.address?.trim());
    if (!next){document.getElementById("gwcRouteSummary").textContent="No remaining stops with addresses.";return;}
    window.open(gwcRouteMapsLink(next.address,"google"),"_blank","noopener,noreferrer");
});
// Round 14: event history is stored on each route record; no new Firestore collection.
const gwcEventKey = () => document.getElementById("gwcSnowEventDate")?.value || "";
const gwcEventNotice = text => { const el=document.getElementById("gwcSnowEventNotice"); if(el) el.textContent=text; };
function gwcEventState(stop) { return (stop.serviceEvents || {})[gwcEventKey()] || null; }
document.getElementById("gwcActivateSnowEvent")?.addEventListener("click", async () => {
    const key=gwcEventKey();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(key)) return gwcEventNotice("Choose an event date.");
    if(!currentUser || !gwcRouteStops.length) return gwcEventNotice("No active stops or signed-in user.");
    if(!confirm(`Activate ${key} for ${gwcRouteStops.length} active stops? Existing visit history and paid jobs will not be changed.`)) return;
    const button=document.getElementById("gwcActivateSnowEvent"); button.disabled=true;
    try {
        for (const stop of gwcRouteStops) {
            const ref=fs.collection("snow_routes").doc(stop.id);
            await fs.runTransaction(async tx => {
                const snap=await tx.get(ref);
                if(!snap.exists) throw new Error("Stop missing: "+stop.id);
                const events=snap.data().serviceEvents || {};
                if(Object.prototype.hasOwnProperty.call(events,key)) return;
                tx.update(ref,{[`serviceEvents.${key}`]:{
                    status:"not-started", notes:"", startedAt:null, completedAt:null,
                    createdAt:firebase.firestore.Timestamp.now(), createdBy:currentUser.uid
                }});
            });
        }
        gwcEventNotice("Event activated. Refresh route to view progress. Existing paid jobs remain unchanged.");
        document.getElementById("gwcRouteRefresh")?.click();
    } catch(e){gwcEventNotice("Activation incomplete. Retry safely: "+e.message);}
    finally {button.disabled=false;}
});
document.getElementById("gwcSnowEventDate")?.addEventListener("change",()=>gwcPaintRouteBoard());
// Forecast is advisory only. Do not auto-activate service from weather predictions.
document.getElementById("gwcWeatherRefresh")?.addEventListener("click",async()=>{
    const box=document.getElementById("gwcWeatherResult"); box.textContent="Loading forecast...";
    try {
        const url="https://api.open-meteo.com/v1/forecast?latitude=38.8339&longitude=-104.8214&daily=snowfall_sum,temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=America%2FDenver&forecast_days=5";
        const response=await fetch(url); if(!response.ok) throw new Error("Forecast unavailable");
        const data=await response.json(); const daily=data.daily;
        box.replaceChildren();
        daily.time.forEach((day,i)=>{
            const row=document.createElement("p");
            row.textContent=`${day}: forecast snow ${daily.snowfall_sum?.[i] ?? "?"} cm; low ${daily.temperature_2m_min?.[i] ?? "?"}°F / high ${daily.temperature_2m_max?.[i] ?? "?"}°F`;
            box.append(row);
        });
    } catch(e){box.textContent="Forecast unavailable. Check your connection or weather provider.";}
});

// ============================================================
// ROUND 15: READ-ONLY NOTIFICATION CENTER AND NAVIGATION BADGES
// ============================================================
  // Round 20: per-device read markers. Counts are not server-synced or push notifications.
  let gwcNotificationBusy=false;
  const gwcAlertKey=()=>"gwc-alerts-read-v1:"+(currentUser?.uid||"unknown");
  function gwcReadAlertIds(){try{return new Set(JSON.parse(localStorage.getItem(gwcAlertKey())||"[]"));}catch{return new Set();}}
  let gwcCurrentAlerts=[];
  function gwcDrawAlerts(){
    const box=document.getElementById("gwcNotificationItems");if(!box)return;
    box.replaceChildren();const read=gwcReadAlertIds();
    const unread=gwcCurrentAlerts.filter(a=>!read.has(a.id));
    for(const a of gwcCurrentAlerts){
      const link=document.createElement("a");link.href=a.hash;
      link.className="gwc-notification-item"+(!read.has(a.id)?" gwc-alert-unread":"");
      link.textContent=(!read.has(a.id)?"● ":"✓ ")+a.label;
      link.addEventListener("click",()=>{read.add(a.id);localStorage.setItem(gwcAlertKey(),JSON.stringify([...read]));gwcDrawAlerts();});
      box.append(link);
    }
    if(!gwcCurrentAlerts.length)box.textContent="No current alerts.";
    const total=document.getElementById("gwcNotificationTotal");if(total)total.textContent=String(unread.length);
    const mobile=document.getElementById("gwcMobileAlertBadge");if(mobile){mobile.textContent=String(unread.length);mobile.hidden=!unread.length;}
    const counts={leads:0,snowApplications:0,jobs:0};
    for(const a of unread)if(a.category in counts)counts[a.category]++;
    for(const [id,count] of Object.entries(counts))document.querySelectorAll(`[data-gwc-badge="${id}"]`).forEach(b=>{b.textContent=String(count);b.hidden=!count;});
    if(navigator.setAppBadge){const task=unread.length?navigator.setAppBadge(unread.length):navigator.clearAppBadge?.();Promise.resolve(task).catch(()=>{});}
  }
  async function gwcRefreshNotifications(){
    const status=document.getElementById("gwcNotificationStatus");
    if(!status||!currentUser||gwcNotificationBusy)return;
    gwcNotificationBusy=true;status.textContent="Checking CRM activity...";
    const categories=[
      {id:"leads",label:"New lead",hash:"#leads",collection:"leads",test:d=>["new","pending","uncontacted"].includes(String(d.status||"new").toLowerCase())},
      {id:"snowApplications",label:"Snow application awaiting review",hash:"#snowApplications",collection:"snow_applications",test:d=>["new","pending","submitted"].includes(String(d.status||"pending").toLowerCase())},
      {id:"jobs",label:"Open job",hash:"#jobs",collection:"jobs",test:d=>!["completed","cancelled","canceled"].includes(String(d.status||"").toLowerCase())}
    ];
    try{
      const results=await Promise.all(categories.map(async c=>({c,snap:await fs.collection(c.collection).get()})));
      gwcCurrentAlerts=results.flatMap(({c,snap})=>snap.docs.filter(isRealRecord).filter(d=>c.test(d.data())).map(d=>({id:c.id+":"+d.id+":"+String(d.data().status||""),category:c.id,label:c.label+": "+(d.data().name||d.data().title||d.id),hash:c.hash})));
      gwcDrawAlerts();status.textContent="Unread markers are saved on this device only. Refresh to check current records.";
    }catch(e){status.textContent="Could not load all alerts: "+e.message;}
    finally{gwcNotificationBusy=false;}
  }
  document.getElementById("gwcRefreshNotifications")?.addEventListener("click",gwcRefreshNotifications);
  document.getElementById("gwcMarkAlertsRead")?.addEventListener("click",()=>{
    if(!currentUser)return;const read=gwcReadAlertIds();gwcCurrentAlerts.forEach(a=>read.add(a.id));
    localStorage.setItem(gwcAlertKey(),JSON.stringify([...read]));gwcDrawAlerts();
  });
  auth.onAuthStateChanged(user=>{if(user)setTimeout(gwcRefreshNotifications,1200);});
// ROUND 16: connection awareness and mobile shortcuts.
// Financial and job writes are deliberately NOT queued while offline.
function gwcUpdateConnectionIndicator() {
    const el=document.getElementById("gwcConnectionIndicator");if(!el)return;
    const online=navigator.onLine;
    el.textContent=online ? "Network connected (server access not verified)" : "Offline: changes may not save";
    el.classList.toggle("gwc-offline",!online);
}
window.addEventListener("online",gwcUpdateConnectionIndicator);
window.addEventListener("offline",gwcUpdateConnectionIndicator);
gwcUpdateConnectionIndicator();
document.getElementById("gwcMobileRefresh")?.addEventListener("click",()=>{
    if(!navigator.onLine) return alert("You appear offline. Reconnect before refreshing.");
    window.location.reload();
});

// Round 18: read-only analytics. Never mutate payment or customer records.
let gwcAnalyticsBusy=false;
async function gwcRefreshAnalytics(){
 const status=document.getElementById("gwcAnalyticsStatus");
 if(!status||!currentUser||gwcAnalyticsBusy)return;
 gwcAnalyticsBusy=true;status.textContent="Loading analytics...";
 const money=c=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(c/100);
 const put=(id,text)=>{const e=document.getElementById(id);if(e)e.textContent=text;};
 try{
  const [jobSnap,quoteSnap,routeSnap]=await Promise.all([fs.collection("jobs").get(),fs.collection("quotes").get(),fs.collection("snow_routes").get()]);
  const records=jobSnap.docs.filter(isRealRecord).map(d=>d.data());
  let received=0,outstanding=0,completed=0;const byCustomer=new Map(),byService=new Map(),byMonth=new Map();
  for(const j of records){
   const price=Math.round(Number(j.price||0)*100);
   const paid=Number.isSafeInteger(j.paymentReceivedCents)?j.paymentReceivedCents:Math.round(Number(j.paymentReceived||0)*100);
   if(!Number.isSafeInteger(price)||!Number.isSafeInteger(paid)||price<0||paid<0)continue;
   received+=paid;outstanding+=Math.max(0,price-paid);
   if(j.status==="completed")completed++;
   if(j.customerId)byCustomer.set(j.customerId,(byCustomer.get(j.customerId)||0)+1);
   const service=j.service||"Other";byService.set(service,(byService.get(service)||0)+paid);
   const month=/^\d{4}-\d{2}/.exec(String(j.scheduledDate||""))?.[0]||"Unscheduled";
   byMonth.set(month,(byMonth.get(month)||0)+paid);
  }
  const quotes=quoteSnap.docs.filter(isRealRecord).map(d=>d.data());
  const decided=quotes.filter(q=>["accepted","declined"].includes(q.status));
  const accepted=decided.filter(q=>q.status==="accepted").length;
  put("gwcAnalyticsReceived",money(received));put("gwcAnalyticsOutstanding",money(outstanding));
  put("gwcAnalyticsCompleted",String(completed));put("gwcAnalyticsRepeat",String([...byCustomer.values()].filter(n=>n>=2).length));
  put("gwcAnalyticsQuotes",decided.length?`${Math.round(100*accepted/decided.length)}% (${accepted}/${decided.length} decided)` : "No decided quotes");
  put("gwcAnalyticsSnow",String(routeSnap.docs.filter(isRealRecord).filter(d=>d.data().active===true).length));
  function rows(id,items){const el=document.getElementById(id);el.replaceChildren();
   for(const [label,cents] of items){const row=document.createElement("p");row.className="gwc-analytics-row";row.textContent=`${label}: ${money(cents)}`;el.append(row);}
   if(!items.length)el.textContent="No records yet.";
  }
  rows("gwcAnalyticsServices",[...byService.entries()].sort((a,b)=>b[1]-a[1]));
  rows("gwcAnalyticsMonths",[...byMonth.entries()].sort((a,b)=>a[0].localeCompare(b[0])));
  status.textContent="Updated from current CRM records. Totals may include manual adjustments; review payment ledgers for discrepancies.";
 }catch(e){status.textContent="Analytics unavailable: "+e.message;}
 finally{gwcAnalyticsBusy=false;}
}
document.getElementById("gwcAnalyticsRefresh")?.addEventListener("click",gwcRefreshAnalytics);
auth.onAuthStateChanged(user=>{if(user)setTimeout(gwcRefreshAnalytics,1600);});

// Round 19: read-only integrity checks, not a security certification.
async function gwcRunSafetyReview(){
 const status=document.getElementById("gwcSafetyReviewStatus");
 const box=document.getElementById("gwcSafetyReviewResults");
 if(!status||!box||!currentUser)return;
 const button=document.getElementById("gwcRunSafetyReview");button.disabled=true;
 box.replaceChildren();status.textContent="Checking job ledgers and event links...";
 const issues=[];let checked=0;
 try{
  const snap=await fs.collection("jobs").get();
  const jobsList=snap.docs.filter(isRealRecord);
  const snowKeys=new Map();
  for(const doc of jobsList){
   const job=doc.data();checked++;
   const price=Math.round(Number(job.price||0)*100);
   const received=Math.round(Number(job.paymentReceived||0)*100);
   if(!Number.isSafeInteger(price)||!Number.isSafeInteger(received)||price<0||received<0||received>price){issues.push(`Job ${doc.id}: invalid balance or price`);continue;}
   const paymentSnap=await doc.ref.collection("payments").get();
   const corrections=await doc.ref.collection("paymentCorrections").get();
   const paid=paymentSnap.docs.reduce((n,d)=>n+Number(d.data().amountCents||0),0);
   const adjusted=corrections.docs.reduce((n,d)=>n+(d.data().status==="approved"?Number(d.data().amountCents||0):0),0);
   if(paid+adjusted!==received)issues.push(`Job ${doc.id}: payment ledger mismatch`);
   if(job.snowRouteId && job.snowEventDate){
    const key=`${job.snowRouteId}:${job.snowEventDate}`;
    if(snowKeys.has(key))issues.push(`Possible duplicate snow visit: ${key}`);
    else snowKeys.set(key,doc.id);
   }
  }
  const report=document.createElement("p");report.textContent=`Checked ${checked} jobs. ${issues.length} issue(s) flagged.`;box.append(report);
  for(const issue of issues){const line=document.createElement("p");line.className="gwc-safety-issue";line.textContent=issue;box.append(line);}
  if(!issues.length){const ok=document.createElement("p");ok.textContent="No issues detected by these checks. Firestore rules, backups, and backend security still require separate testing.";box.append(ok);}
  status.textContent="Read-only review complete.";
 }catch(e){status.textContent="Review incomplete: "+e.message;}
 finally{button.disabled=false;}
}
document.getElementById("gwcRunSafetyReview")?.addEventListener("click",gwcRunSafetyReview);
