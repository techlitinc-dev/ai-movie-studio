import React from 'react';
import { createRoot } from 'react-dom/client';
import './landing.css';
import LandingLayout from './landing/LandingLayout';
import LandingNav from './landing/LandingNav';
import LandingFooter from './landing/LandingFooter';

const WiderrufPage: React.FC = () => {
  return (
    <LandingLayout>
      <header className="landing-hero page-hero reveal">
        <LandingNav />
        <div className="hero-grid">
          <div className="hero-copy">
            <span className="chip">Legal</span>
            <h1>Right of Withdrawal</h1>
            <p>
              Information about consumers' right of withdrawal under applicable law.
            </p>
          </div>
        </div>
      </header>

      <section className="section reveal legal-copy">
        <div className="section-header">
          <h2>Right of Withdrawal</h2>
        </div>
        <div className="docs-card">
          <p>
            Consumers generally have a 14-day right of withdrawal. For digital services
            provided at your express request before this period expires, the right of withdrawal
            may end early in accordance with applicable law.
          </p>
          <p>
            To exercise your right of withdrawal, send a clear statement by email to
            luikienle@gmail.com.
          </p>
        </div>
      </section>

      <LandingFooter />
    </LandingLayout>
  );
};

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<WiderrufPage />);
}

export default WiderrufPage;
