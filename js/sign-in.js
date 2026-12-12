
// TODO: Replace the following with your app's Firebase project configuration
// See: https://firebase.google.com/docs/web/learn-more#config-object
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
firebase.auth().onAuthStateChanged(
    (user) => {

        if (user) {

            window.location.href =
                "./dashboard.html";

        }

    }
);
function emailLogin() {

    const email =
        document.getElementById("email").value;

    const password =
        document.getElementById("password").value;

    auth.signInWithEmailAndPassword(
        email, password
    )
    .then(() => {

        window.location.href =
            "./dashboard.html";

    })
    .catch(error => {

        alert(error.message);

    });

}

async function googleLogin() {

    try {

        const provider =
            new firebase.auth.GoogleAuthProvider();

        const result =
            await firebase.auth()
                .signInWithPopup(provider);

        console.log(
            "SUCCESS:",
            result.user
        );

        alert(
            "Logged in as " +
            result.user.email
        );

        window.location.href =
            "./dashboard.html";

    } catch(error) {

        console.error(error);

        alert(error.message);

    }

}
/*const database = firebase.database();

async function signIn() {

    console.log("Sign in clicked");

    const id =
        document.getElementById("id").value;

    const pword =
        document.getElementById("pword").value;

    console.log("ID:", id);

    try {

        const snapshot =
            await database.ref("/").once("value");

        console.log("Snapshot:", snapshot);

        const data =
            snapshot.val();

        console.log("Data:", data);

        if (
            data.ids &&
            data.ids.includes(id)
        ) {

            console.log("ID Found");

            if (data[id] === pword) {

                console.log("Password correct");

            } else {

                console.log("Password incorrect");

            }

        } else {

            console.log("ID not found");

        }

    } catch(error) {

        console.error(error);

    }
    console.log(id);
}*/
