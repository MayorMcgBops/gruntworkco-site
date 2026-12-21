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

        } catch (error) {
            console.error("Dashboard initialization error:", error);
            showMessage("Unable to load dashboard: " + error.message);
        }
    });

    initializeLeadForm();
    initializeCustomerForm();
    initializeScrollSpy();
    initializeJobForm();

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
        card.tabIndex = 0;

        card.setAttribute("role", "button");

        card.setAttribute(
            "aria-label",
            "View job: " + (job.title || "Untitled Job")
        );

        card.addEventListener("click", event => {

            if (event.target.closest("button")) return;

            openJobProfile(job.id);

        });

        card.addEventListener("keydown", event => {

            if (event.target !== card) return;

            if (event.key === "Enter" || event.key === " ") {

                event.preventDefault();

                openJobProfile(job.id);

            }

        });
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

        if (stopLeadListener) {
            stopLeadListener();
        }

        if (stopCustomerListener) {
            stopCustomerListener();
        }

        if (stopJobListener) {
            stopJobListener();
        }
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
        { id: "jobs", nav: "#jobs" }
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
            paymentStatus: document.getElementById("jobPaymentStatus").value,
            notes: document.getElementById("jobNotes").value.trim(),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        };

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
    document.getElementById("jobService").value = job.service || "Other";
    document.getElementById("jobDate").value = job.scheduledDate || "";
    document.getElementById("jobStatus").value = job.status || "scheduled";
    document.getElementById("jobPrice").value = job.price ?? 0;
    document.getElementById("jobPaymentStatus").value =
        job.paymentStatus || "unpaid";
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
}

// =====================================================
// JOB PROFILE MODAL
// =====================================================

let activeProfileJobId = null;
let previousJobFocus = null;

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
}

function closeJobProfile() {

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