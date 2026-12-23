import Link from "next/link";

import { SiteCompliance } from "../components/SiteCompliance";
import { RegisterClosed } from "./RegisterClosed";
import "../login/login.css";
import "./register.css";

export default function RegisterPage() {
  return (
    <main className="login-page register-page">
      <header className="login-header">
        <Link className="login-brand" href="/login">
          <span>F</span>
          <b>FORGE HR OS</b>
        </Link>
      </header>
      <section className="register-layout" data-motion="immersive">
        <RegisterClosed />
      </section>
      <SiteCompliance className="register-compliance" />
    </main>
  );
}
