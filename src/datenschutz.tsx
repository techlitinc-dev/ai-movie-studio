import React from 'react';
import { createRoot } from 'react-dom/client';
import './landing.css';
import LandingLayout from './landing/LandingLayout';
import LandingNav from './landing/LandingNav';
import LandingFooter from './landing/LandingFooter';

const DatenschutzPage: React.FC = () => {
  return (
    <LandingLayout>
      <header className="landing-hero page-hero reveal">
        <LandingNav />
        <div className="hero-grid">
          <div className="hero-copy">
            <span className="chip">Legal</span>
            <h1>Privacy Policy</h1>
            <p>
              Information about how personal data is processed when you use this website
              and its associated services.
            </p>
          </div>
        </div>
      </header>

      <section className="section reveal legal-copy">
        <div className="section-header">
          <h2>Overview</h2>
        </div>
        <div className="docs-card">
          <p>Controller: Ludwig Maximillian Kienle, Gaertnerweg 15, 898081 Ulm, Germany.</p>
          <p>Contact: luikienle@gmail.com, +49 152 36760377.</p>
          <p>
            We process data only as necessary to provide the website, communicate with you,
            and fulfil contracts.
          </p>
          <p>
            Data subjects have the legal rights to access, rectification, erasure,
            restriction of processing, and objection.
          </p>
        </div>
      </section>

      <LandingFooter />
    </LandingLayout>
  );
};

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<DatenschutzPage />);
}

export default DatenschutzPage;
