import React from 'react';
import { createRoot } from 'react-dom/client';
import './landing.css';
import LandingLayout from './landing/LandingLayout';
import LandingNav from './landing/LandingNav';
import LandingFooter from './landing/LandingFooter';

const AgbPage: React.FC = () => {
  return (
    <LandingLayout>
      <header className="landing-hero page-hero reveal">
        <LandingNav />
        <div className="hero-grid">
          <div className="hero-copy">
            <span className="chip">Legal</span>
            <h1>Terms and Conditions</h1>
            <p>
              The following terms govern services, delivery, and billing for work with
              AI Movie Studio.
            </p>
          </div>
        </div>
      </header>

      <section className="section reveal legal-copy">
        <div className="section-header">
          <h2>Summary</h2>
        </div>
        <div className="docs-card">
          <p>The scope of services and delivery dates are agreed in writing for each project.</p>
          <p>Billing follows the quote, selected package, or agreed usage model.</p>
          <p>Usage rights transfer to the agreed extent after full payment.</p>
          <p>Details concerning liability, warranties, and terms are specified in the applicable contract.</p>
        </div>
      </section>

      <LandingFooter />
    </LandingLayout>
  );
};

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<AgbPage />);
}

export default AgbPage;
