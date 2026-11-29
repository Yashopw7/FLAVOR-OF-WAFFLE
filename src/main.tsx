import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyC4XpOb5huUaaNym079JZp-G1HKQRTpTCY",
  authDomain: "upheld-condition-2wpgt.firebaseapp.com",
  projectId: "upheld-condition-2wpgt",
  storageBucket: "upheld-condition-2wpgt.firebasestorage.app",
  messagingSenderId: "208042142038",
  appId: "1:208042142038:web:042659cd3c636f3f03cef7"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
createRoot(document.getElementById('root')!).render(<App />);
