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
var role, realName, email, phone, uDLoaded = false;
async function loadDashboardStats() {
    const collections = [
        "leads",
        "customers",
        "quotes",
        "snow_routes",
        "projects",
        "reviews"
    ];
    try {
            for (const collection of collections) {
                const snapshot = await fs.collection(collection).get();

                // Ignore setup documents in dashboard counts
                const realRecords = snapshot.docs.filter(
                    doc => doc.id !== "setup"
                );

                console.log(collection, realRecords.length);
            }
        } catch (error) {
            console.error("Firestore error:", error.code, error.message);
        }
}
function onStart() {

    auth.onAuthStateChanged(
        (user) => {

            if (!user) {

                window.location.href =
                    "./sign-in.html";

                return;

            }

            const snapshot =
                rtdb.ref(
                    user.uid
                );

            snapshot.on(
                "value",
                (data) => {

                    const userData =
                        data.val();

                    console.log(userData);

                    role =
                        userData.role;

                    realName =
                        userData.name;

                    email =
                        userData.email;

                    phone =
                        userData.phone;
                     

                }
            );

        }
    );
    loadDashboardStats().then(() => {
        console.log("Dashboard stats loaded");
    })
    
}


function logout() {
    console.log("Role:", role);
    console.log("Name:", realName);
    console.log("Email:", email);
    console.log("Phone:", phone);
    firebase.auth()
        .signOut()
        .then(() => {

            window.location.href =
                "./sign-in.html";

        });

}
