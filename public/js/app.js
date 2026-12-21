/*
============================================================
GRUNTWORKCO
app.js

Purpose:
Frontend behavior for the public website.

Features:
✓ Mobile Menu
✓ Seasonal Popup
✓ Dark Mode
✓ Scroll Animations
✓ Before/After Slider
✓ Future Admin Hooks

Author:
Future You
============================================================
*/

/*
============================================================
DOM READY
============================================================
*/

document.addEventListener("DOMContentLoaded", () => {

    initializeMobileMenu();

    initializeSeasonalPopup();

    initializeDarkMode();

    initializeRevealAnimations();

    initializeBeforeAfterSlider();

});

/*
============================================================
MOBILE MENU
============================================================
*/

function initializeMobileMenu() {

    const menuButton =
        document.getElementById("mobileMenuBtn");

    const mobileMenu =
        document.getElementById("mobileMenu");

    if (!menuButton || !mobileMenu) {
        return;
    }

    menuButton.addEventListener("click", () => {

        const isOpen =
            mobileMenu.classList.contains("active");

        if (isOpen) {

            mobileMenu.classList.remove("active");

            menuButton.innerHTML = "☰";

        } else {

            mobileMenu.classList.add("active");

            menuButton.innerHTML = "✕";
        }

    });

}

/*
============================================================
SEASONAL POPUP
============================================================

Displays only once every 7 days.

Future:
Admin dashboard can update:
- popup title
- popup content
- popup image
- popup expiration date

============================================================
*/

function initializeSeasonalPopup() {

    const popup =
        document.getElementById("seasonalPopup");

    const closeButton =
        document.querySelector(".popup-close");

    if (!popup) return;

    const lastSeen =
        localStorage.getItem("gwc_popup_seen");

    const oneDay =
        24 * 60 * 60 * 1000;

    if (
        !lastSeen ||
        Date.now() - Number(lastSeen) > oneDay
    ) {

        setTimeout(() => {

            popup.classList.remove("hidden");

        }, 1500);

    }

    if (closeButton) {

        closeButton.addEventListener("click", () => {

            popup.classList.add("hidden");

            localStorage.setItem(
                "gwc_popup_seen",
                Date.now()
            );

        });

    }

}
/*
============================================================
DARK MODE
============================================================

Future:
Admin dashboard can set preferred mode
inside database.

Modes:
light
dark
auto

============================================================
*/

function initializeDarkMode() {

    const savedTheme =
        localStorage.getItem("gwc_theme");

    if (savedTheme === "dark") {

        enableDarkMode();

    }

}

function enableDarkMode() {

    document.body.classList.add("dark-mode");

    localStorage.setItem(
        "gwc_theme",
        "dark"
    );

}

function disableDarkMode() {

    document.body.classList.remove(
        "dark-mode"
    );

    localStorage.setItem(
        "gwc_theme",
        "light"
    );

}

function toggleDarkMode() {

    const darkModeEnabled =
        document.body.classList.contains(
            "dark-mode"
        );

    if (darkModeEnabled) {

        disableDarkMode();

    } else {

        enableDarkMode();

    }

}

/*
============================================================
SCROLL REVEAL ANIMATIONS
============================================================
*/

function initializeRevealAnimations() {

    const animatedElements =
        document.querySelectorAll(
            ".service-card, .project-card, .review-card"
        );

    const observer =
        new IntersectionObserver(
            (entries) => {

                entries.forEach(entry => {

                    if (
                        entry.isIntersecting
                    ) {

                        entry.target.classList.add(
                            "reveal"
                        );

                    }

                });

            },
            {
                threshold: 0.15
            }
        );

    animatedElements.forEach(item => {

        observer.observe(item);

    });

}

/*
============================================================
BEFORE / AFTER SLIDER

Future:
Connect real project photos.

Requires:

<div class="slider-handle"></div>

============================================================
*/

function initializeBeforeAfterSlider() {

    const slider =
        document.querySelector(".hero-slider");

    if (!slider) return;

    const updatePosition = (x) => {

        const rect =
            slider.getBoundingClientRect();

        let position =
            ((x - rect.left) / rect.width) * 100;

        position =
            Math.max(
                0,
                Math.min(100, position)
            );

        slider.style.setProperty(
            "--slider-position",
            `${position}%`
        );

    };

    slider.addEventListener("mousemove", (e) => {
        updatePosition(e.clientX);
    });

    slider.addEventListener("touchmove", (e) => {
        updatePosition(
            e.touches[0].clientX
        );
    });

}

/*
============================================================
SMOOTH ANCHOR LINKS
============================================================
*/

document.addEventListener(
    "click",
    (event) => {

        const link =
            event.target.closest(
                'a[href^="#"]'
            );

        if (!link) {
            return;
        }

        const targetId =
            link.getAttribute("href");

        const target =
            document.querySelector(
                targetId
            );

        if (!target) {
            return;
        }

        event.preventDefault();

        target.scrollIntoView({
            behavior: "smooth"
        });

    }
);

/*
============================================================
SCROLL TO TOP

Future:
Reusable utility across site.

============================================================
*/

function scrollToTop() {

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

}

/*
============================================================
FUTURE LEAD TRACKING

Placeholder function.

Future:
POST to backend.

============================================================
*/

async function submitLead(data) {

    console.log(
        "Lead submitted:",
        data
    );

}

/*
============================================================
FUTURE REVIEW FETCHING

Admin CMS Support Placeholder

============================================================
*/

async function loadReviews() {

    console.log(
        "Load reviews from API"
    );

}

/*
============================================================
FUTURE PROJECT FETCHING

Admin CMS Support Placeholder

============================================================
*/

async function loadProjects() {

    console.log(
        "Load projects from API"
    );

}

/*
============================================================
DEBUG
============================================================
*/

console.log(
    "GruntWorkCo initialized successfully."
);

const sections = document.querySelectorAll("section[id]");
const navLinks = document.querySelectorAll(".desktop-nav a");

window.addEventListener("scroll", () => {

    let current = "";

    sections.forEach(section => {

        const sectionTop = section.offsetTop - 120;
        const sectionHeight = section.offsetHeight;

        if(
            window.scrollY >= sectionTop &&
            window.scrollY < sectionTop + sectionHeight
        ){
            current = section.getAttribute("id");
        }

    });

    navLinks.forEach(link => {

        link.classList.remove("active");

        if(
            link.getAttribute("href") === `#${current}`
        ){
            link.classList.add("active");
        }

    });

});

const drivewayCheckbox =
    document.getElementById("applyDriveway");

const drivewaySizeGroup =
    document.getElementById("drivewaySizeGroup");

const drivewaySizeSelect =
    document.getElementById("snowDrivewaySize");

function updateDrivewaySizeVisibility() {

    if (!drivewayCheckbox || !drivewaySizeGroup || !drivewaySizeSelect) return;
    const drivewaySelected = drivewayCheckbox.checked;

    drivewaySizeGroup.hidden = !drivewaySelected;

    drivewaySizeSelect.required = drivewaySelected;

    if (!drivewaySelected) {
        drivewaySizeSelect.value = "";
    }

}

if (drivewayCheckbox) drivewayCheckbox.addEventListener(
    "change",
    updateDrivewaySizeVisibility
);

updateDrivewaySizeVisibility();
// Public snow application: validates locally. A secure submission backend is still required.
function initializeSnowApplication() {
    const form = document.getElementById("snowApplicationForm");
    if (!form) return;
    const message = document.getElementById("snowApplicationMessage");
    form.addEventListener("submit", event => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        const application = {
            name: document.getElementById("snowName").value.trim(),
            email: document.getElementById("snowEmail").value.trim(),
            phone: document.getElementById("snowPhone").value.trim(),
            address: document.getElementById("snowPropertyAddress").value.trim(),
            neighborhood: document.getElementById("snowNeighborhood").value.trim(),
            driveway: document.getElementById("applyDriveway").checked,
            drivewaySize: document.getElementById("applyDriveway").checked ? document.getElementById("snowDrivewaySize").value : "",
            sidewalk: document.getElementById("applySidewalk").checked,
            walkway: document.getElementById("applyWalkway").checked,
            iceMelt: document.getElementById("applyIceMelt").checked,
            frequency: document.getElementById("snowFrequency").value,
            notes: document.getElementById("snowApplicationNotes").value.trim()
        };
        if (!application.driveway && !application.sidewalk && !application.walkway && !application.iceMelt) {
            message.textContent = "Please select at least one snow service.";
            return;
        }
        if (!application.name || !application.email || !application.phone || !application.address) {
            message.textContent = "Please complete all required contact fields.";
            return;
        }
        // The backend will receive application once securely connected.
        message.textContent = "Your form is complete, but online submission is not connected yet. Please call or text GruntWorkCo to apply.";
    });
}
document.addEventListener("DOMContentLoaded", initializeSnowApplication);
