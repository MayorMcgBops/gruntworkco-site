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
function checkAuth() {

    firebase.auth().onAuthStateChanged(
        (user) => {
            if (!user) {
                window.location.href = "./admin/sign-in.html";
            }
        }
    );
}
function logout() {

    firebase.auth()
        .signOut()
        .then(() => {

            window.location.href =
                "/admin/sign-in.html";

        });

}
