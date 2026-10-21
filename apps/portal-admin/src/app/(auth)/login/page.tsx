import { Card, Logo } from "@fxp/design-system";
import { LoginForm } from "@/components/login-form";

const benefits = [
  ["One login", "Use the account created for you by Futxperform."],
  ["Workspace access", "Open the tools assigned to your role."],
  ["Team availability", "Keep your current working status visible."],
  ["Secure access", "Your permissions remain role-based and protected."],
];

export default function Login() {
  return (
    <main className="hub-login">
      <link rel="preload" as="image" href="/login-player.webp" fetchPriority="high" />
      <section className="hub-intro" aria-labelledby="hub-title">
        <div className="hub-pitch-lines" aria-hidden="true" />
        <div className="hub-intro-content">
          <a className="hub-brand" href="/login" aria-label="Futxperform Operations Hub">
            <Logo width={66} alt="" />
            <span>FUTXPERFORM<small>Operations hub</small></span>
          </a>
          <p className="hub-eyebrow">Built by players. For players.</p>
          <h1 id="hub-title">One team.<br />One secure hub.</h1>
          <p className="hub-description">Access your Futxperform workspaces, update your availability and continue your daily operations from one central place.</p>
          <div className="hub-benefits">
            {benefits.map(([title, description]) => (
              <Card key={title} className="hub-benefit"><h2>{title}</h2><p>{description}</p></Card>
            ))}
          </div>
        </div>
        <p className="hub-security">Secure password access <span aria-hidden="true">•</span> Role-based permissions</p>
      </section>
      <section className="hub-signin" aria-labelledby="login-title">
        <Card className="hub-login-card">
          <Logo width={52} alt="Futxperform" />
          <p className="hub-eyebrow">Futxperform · Hub</p>
          <h2 id="login-title">Sign in</h2>
          <p className="hub-login-description">Use your Futxperform Hub email and password.</p>
          <LoginForm />
        </Card>
      </section>
    </main>
  );
}
