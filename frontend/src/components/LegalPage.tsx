import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { usePageTitle } from './ui';

/**
 * Privacy policy and terms of use. Keep these in step with what the app actually stores and sends.
 * Set CONTACT_EMAIL to an address you read before going public; the contact lines stay hidden until then.
 */
const CONTACT_EMAIL = '';
const LAST_UPDATED = '29 November 2026';

type Section = { heading: string; body: ReactNode };

const contact = CONTACT_EMAIL ? <> or email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></> : null;

const PRIVACY: Section[] = [
  {
    heading: 'The short version',
    body: <p>Afterword stores only what it needs to run your account: who you are, the recaps you save and where you are up to in each show. We don’t sell your data, show ads, or use tracking cookies. You can delete everything at any time from <Link to="/settings">Settings</Link>.</p>,
  },
  {
    heading: 'What we store',
    body: (
      <ul>
        <li><strong>Your account:</strong> your name and email address. For email sign-in, a scrambled (hashed) version of your password, never the password itself. For Google sign-in, your Google account ID and profile picture.</li>
        <li><strong>Your recaps:</strong> the recaps you make while signed in, the show and episodes they cover, and whether you’ve shared them.</li>
        <li><strong>Your progress:</strong> the last episode you’ve watched in each show, so the app can pick up where you left off.</li>
        <li><strong>Usage limits:</strong> short-lived counters tied to your account or internet (IP) address, used to stop abuse. For guests, the free-recap counter lasts 30 days.</li>
        <li><strong>Server logs:</strong> technical records of requests (page, time, result) kept to fix problems.</li>
      </ul>
    ),
  },
  {
    heading: 'Questions you ask',
    body: <p>When you ask a question about a recap, the question is sent to Google’s Gemini service (or, if it’s unavailable, a backup AI service) to write the answer. We keep answers in a shared cache so the same question about the same episode can be answered again without asking Gemini. Cached answers aren’t linked to your account. Please don’t put personal information in questions.</p>,
  },
  {
    heading: 'Cookies and local storage',
    body: (
      <ul>
        <li><strong>Sign-in cookie:</strong> keeps you signed in for up to 7 days. It’s required for accounts to work.</li>
        <li><strong>Google sign-in cookie:</strong> a short-lived cookie (10 minutes) that protects the Google sign-in step.</li>
        <li><strong>On your device only:</strong> your appearance setting, narrator choice and the episodes you last picked for each show are saved in your browser and never sent to us.</li>
      </ul>
    ),
  },
  {
    heading: 'Services we use',
    body: (
      <ul>
        <li><strong>Google:</strong> sign-in (if you choose it), and Gemini to write recaps, answers and narration. Google receives episode information and your questions, not your account details.</li>
        <li><strong>Backup AI service:</strong> if Gemini is unavailable, recaps and answers may be written by Groq or xAI instead. They receive the same episode information and questions, never your account details.</li>
        <li><strong>TMDB</strong> (The Movie Database) and <strong>TVmaze:</strong> show details, episode guides and images. Your browser loads posters straight from TMDB, so TMDB can see your IP address.</li>
        <li><strong>Google Fonts:</strong> the typeface, loaded by your browser.</li>
      </ul>
    ),
  },
  {
    heading: 'Shared links',
    body: <p>When you share a recap, anyone with the link can read it, along with your first name. Link previews (in apps like WhatsApp) show the show, the episode range and the show’s image, never plot details. You can make a recap private again at any time, which turns the link off.</p>,
  },
  {
    heading: 'Deleting your data',
    body: <p>Delete a single recap from <Link to="/recaps">My recaps</Link>, or delete your whole account in <Link to="/settings">Settings</Link>. Deleting your account removes your profile, saved recaps, shared links and progress straight away. Copies in short-lived caches and backups expire on their own.</p>,
  },
  {
    heading: 'Changes and contact',
    body: <p>If this policy changes, we’ll update the date at the top of this page. Questions about your data? Use the account settings{contact}.</p>,
  },
];

const TERMS: Section[] = [
  {
    heading: 'Using Afterword',
    body: <p>Afterword writes spoiler-free recaps of TV shows up to the episode you choose. You can use it as a guest for a limited number of recaps, or with a free account for more. By using Afterword, you agree to these terms.</p>,
  },
  {
    heading: 'Your account',
    body: <p>Keep your sign-in details to yourself; you’re responsible for what happens on your account. You must be old enough to agree to these terms where you live. We may suspend accounts that abuse the service, for example by automated mass requests or attempts to get around usage limits.</p>,
  },
  {
    heading: 'About the recaps',
    body: <p>Recaps and answers are written by an AI model from publicly available episode summaries. They can contain mistakes or miss details, and we can’t guarantee they’re completely spoiler-free. They’re for personal, non-commercial use.</p>,
  },
  {
    heading: 'Sharing',
    body: <p>Only share recaps in ways that respect other people, and remember that anyone with a shared link can read it. Don’t use Afterword to publish content that’s unlawful or harmful.</p>,
  },
  {
    heading: 'Show information',
    body: <p>Show details and images come from TMDB and TVmaze and belong to their respective owners. This product uses the TMDB API but is not endorsed or certified by TMDB. Afterword isn’t affiliated with any TV network or studio.</p>,
  },
  {
    heading: 'Availability and liability',
    body: <p>Afterword is provided “as is”. We work to keep it running, but it may sometimes be unavailable, and features may change. To the extent the law allows, we aren’t liable for indirect losses arising from using it.</p>,
  },
  {
    heading: 'Changes and contact',
    body: <p>We may update these terms; the date at the top shows the latest version. If you keep using Afterword after a change, the new terms apply. See also our <Link to="/privacy">privacy policy</Link>{contact ? <>. Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></> : ''}.</p>,
  },
];

export default function LegalPage({ page }: { page: 'privacy' | 'terms' }) {
  const title = page === 'privacy' ? 'Privacy policy' : 'Terms of use';
  usePageTitle(title);
  const sections = page === 'privacy' ? PRIVACY : TERMS;
  return (
    <div className="container container-narrow page legal">
      <header className="legal-head">
        <h1>{title}</h1>
        <p>Last updated {LAST_UPDATED}</p>
      </header>
      {sections.map((section) => (
        <section key={section.heading} className="legal-section">
          <h2>{section.heading}</h2>
          {section.body}
        </section>
      ))}
      <nav className="legal-switch" aria-label="Legal pages">
        {page === 'privacy' ? <Link to="/terms">Read the terms of use →</Link> : <Link to="/privacy">Read the privacy policy →</Link>}
      </nav>
    </div>
  );
}
