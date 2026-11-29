# Onboarding Mini-Tours Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add per-page onboarding walkthroughs ("mini-tours") that show once per page for new users, using react-joyride, persisted per-account in Supabase.

**Architecture:** A single `<PageTour pageKey={currentPageName} />` renders inside `Layout.jsx`. It looks up Hebrew step definitions for the current page, checks a `tours_seen` JSONB map on the user's profile, and (if unseen) runs a react-joyride tour that spotlights elements tagged with `data-tour="..."`. On finish/skip it persists `{ [pageKey]: true }` to `profiles.tours_seen`. A Settings button resets the map to replay tours.

**Tech Stack:** React 18, Vite, Supabase (`profiles` table), react-joyride, Radix/shadcn UI, Tailwind. Tests: vitest (node env, no DOM — pure-function tests only).

## Global Constraints

- All user-facing tour copy is in **Hebrew**; the app is **RTL** (`dir="rtl"`).
- Persistence uses the existing entity helper: `wedflow.entities.User.update(user.id, { ... })` (`User` → `profiles`).
- Reads use the profile already in `WeddingContext` — do not add per-page fetches.
- Persist failures must be logged (`console.error`) and must NOT throw into render.
- react-joyride version: `^2.9.3` (supports React 18).
- Migration files live in `supabase/migrations/`, numbered sequentially; next number is `0015`.
- Match existing code style (JSX, no TypeScript, `@/` path alias).

---

### Task 1: Add `tours_seen` to profiles (schema + API shaping)

**Files:**
- Create: `supabase/migrations/0015_profile_tours_seen.sql`
- Modify: `src/api/wedflowClient.js:68-73` (the `auth.me()` return object)

**Interfaces:**
- Produces: `profiles.tours_seen` JSONB column (default `{}`); `wedflow.auth.me()` now returns a `tours_seen` field (an object).

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/0015_profile_tours_seen.sql`:

```sql
-- Per-user map of which page onboarding tours have been seen/dismissed, e.g.
-- {"Dashboard": true, "Guests": true}. Keyed by page name (pages.config.js keys).
-- Client reads/writes it via the profiles row; profiles_self_update RLS (0008)
-- already lets a user update their own row, so no policy change is needed.
alter table profiles add column if not exists tours_seen jsonb not null default '{}'::jsonb;
```

- [ ] **Step 2: Apply the migration locally**

Run: `npx supabase migration up` (or restart the local stack via the `run-local` skill).
Expected: migration `0015_profile_tours_seen` applies with no error.

- [ ] **Step 3: Surface `tours_seen` in `auth.me()`**

In `src/api/wedflowClient.js`, the `me()` return currently is:

```js
    return {
      id: user.id,
      email: user.email,
      full_name: profile?.full_name ?? user.email,
      is_platform_admin: profile?.is_platform_admin ?? false,
    };
```

Add the `tours_seen` field:

```js
    return {
      id: user.id,
      email: user.email,
      full_name: profile?.full_name ?? user.email,
      is_platform_admin: profile?.is_platform_admin ?? false,
      tours_seen: profile?.tours_seen ?? {},
    };
```

- [ ] **Step 4: Verify the field flows through**

Run: `npm run dev` (or `run-local`), log in, and in the browser console run:
`await window.__wedflow?.auth?.me?.()` — if that helper isn't exposed, instead add a temporary `console.log` or inspect via the app. Simpler check: proceed; Task 4's manual verification confirms `user.tours_seen` is populated.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/0015_profile_tours_seen.sql src/api/wedflowClient.js
git commit -m "feat: add profiles.tours_seen column and surface it in auth.me()"
```

---

### Task 2: `nextToursSeen` pure helper (TDD)

**Files:**
- Create: `src/lib/tours/toursSeen.js`
- Test: `tests/unit/tours-seen.test.js`

**Interfaces:**
- Produces: `nextToursSeen(prev: object|null|undefined, pageKey: string) => object` — returns a new map with `pageKey` set true, preserving existing keys.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/tours-seen.test.js`:

```js
import { describe, it, expect } from 'vitest';
import { nextToursSeen } from '@/lib/tours/toursSeen';

describe('nextToursSeen', () => {
  it('marks a page as seen', () => {
    expect(nextToursSeen({}, 'Dashboard')).toEqual({ Dashboard: true });
  });
  it('keeps previously seen pages', () => {
    expect(nextToursSeen({ Guests: true }, 'Dashboard')).toEqual({ Guests: true, Dashboard: true });
  });
  it('handles null/undefined prev', () => {
    expect(nextToursSeen(null, 'Dashboard')).toEqual({ Dashboard: true });
    expect(nextToursSeen(undefined, 'Checklist')).toEqual({ Checklist: true });
  });
  it('is idempotent for an already-seen page', () => {
    expect(nextToursSeen({ Dashboard: true }, 'Dashboard')).toEqual({ Dashboard: true });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/unit/tours-seen.test.js`
Expected: FAIL — cannot resolve `@/lib/tours/toursSeen`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/lib/tours/toursSeen.js`:

```js
// Returns a new tours_seen map with `pageKey` marked seen, preserving prior keys.
export function nextToursSeen(prev, pageKey) {
  return { ...(prev || {}), [pageKey]: true };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/unit/tours-seen.test.js`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/tours/toursSeen.js tests/unit/tours-seen.test.js
git commit -m "feat: add nextToursSeen helper with tests"
```

---

### Task 3: `refreshProfile()` in WeddingContext

**Files:**
- Modify: `src/lib/WeddingContext.jsx` (add helper + expose in context value)

**Interfaces:**
- Consumes: `wedflow.auth.me()` (from Task 1, now includes `tours_seen`).
- Produces: `refreshProfile(): Promise<void>` on the `useWedding()` context — re-fetches the profile and calls `setProfile`.

- [ ] **Step 1: Add the `refreshProfile` function**

In `src/lib/WeddingContext.jsx`, after the existing `refreshWeddings` function definition, add:

```js
  const refreshProfile = async () => {
    try {
      const me = await wedflow.auth.me();
      setProfile(me);
    } catch (e) {
      console.error('refreshProfile failed', e);
    }
  };
```

- [ ] **Step 2: Expose it in the context value**

In the `WeddingContext.Provider` `value={{ ... }}`, add `refreshProfile` to the object. The line currently reads:

```js
      selectWedding, refreshWeddings, isLoading,
```

Change it to:

```js
      selectWedding, refreshWeddings, refreshProfile, isLoading,
```

- [ ] **Step 3: Verify the app still builds**

Run: `npm run build` (or confirm `npm run dev` compiles with no errors).
Expected: build succeeds; no reference errors.

- [ ] **Step 4: Commit**

```bash
git add src/lib/WeddingContext.jsx
git commit -m "feat: add refreshProfile to WeddingContext"
```

---

### Task 4: PageTour component + Dashboard tour (end-to-end)

**Files:**
- Modify: `package.json` (add `react-joyride`)
- Create: `src/lib/tours/tourSteps.js`
- Create: `src/components/PageTour.jsx`
- Modify: `src/Layout.jsx` (import + render PageTour; add `data-tour="main-nav"` to `<nav>`)
- Modify: `src/pages/Dashboard.jsx` (add `data-tour` attributes)

**Interfaces:**
- Consumes: `nextToursSeen` (Task 2), `refreshProfile` + `user` (Task 3), `TOURS` (this task).
- Produces: `TOURS` (object keyed by page name → array of Joyride steps); `<PageTour pageKey={string} />` default export.

- [ ] **Step 1: Install react-joyride**

Run: `npm install react-joyride@^2.9.3`
Expected: installs and updates `package.json` / lockfile. If a peer-dep conflict appears, re-run with `npm install react-joyride@^2.9.3 --legacy-peer-deps`.

- [ ] **Step 2: Create the tour step definitions (Dashboard only for now)**

Create `src/lib/tours/tourSteps.js`:

```js
// Onboarding tour steps, keyed by page name (matches pages.config.js keys and
// Layout's currentPageName). Each step targets an element tagged data-tour="...".
// All copy is Hebrew (RTL). Guests/Checklist tours are added in later tasks.
export const TOURS = {
  Dashboard: [
    {
      target: '[data-tour="main-nav"]',
      title: 'ברוכים הבאים ל-WedFlow',
      content: 'מכאן תנווטו בין כל חלקי מתכנן החתונה — מוזמנים, צ׳ק ליסט, הוצאות ותשלומים.',
      disableBeacon: true,
    },
    {
      target: '[data-tour="dashboard-kpis"]',
      title: 'תמונת מצב',
      content: 'הכרטיסים כאן מסכמים את התקציב, ההוצאות והמוזמנים שלכם במבט אחד.',
    },
    {
      target: '[data-tour="dashboard-quick-actions"]',
      title: 'פעולות מהירות',
      content: 'קיצורי דרך להוספת הוצאה, מוזמן או תשלום — ישירות מהדשבורד.',
    },
  ],
};
```

- [ ] **Step 3: Create the PageTour component**

Create `src/components/PageTour.jsx`:

```jsx
import React, { useEffect, useRef, useState } from 'react';
import Joyride, { STATUS } from 'react-joyride';
import { useWedding } from '@/lib/WeddingContext';
import { wedflow } from '@/api/wedflowClient';
import { TOURS } from '@/lib/tours/tourSteps';
import { nextToursSeen } from '@/lib/tours/toursSeen';

const LOCALE = { back: 'הקודם', next: 'הבא', skip: 'דלג', last: 'סיום', close: 'סגור' };

export default function PageTour({ pageKey }) {
  const { user, refreshProfile } = useWedding();
  const steps = TOURS[pageKey] || [];
  const alreadySeen = !!user?.tours_seen?.[pageKey];
  const [run, setRun] = useState(false);
  const savedRef = useRef(false);

  useEffect(() => {
    setRun(false);
    savedRef.current = false;
    if (!user || alreadySeen || steps.length === 0) return;
    // Delay so the page DOM (and data-tour targets) has painted.
    const t = setTimeout(() => setRun(true), 500);
    return () => clearTimeout(t);
  }, [pageKey, user?.id, alreadySeen, steps.length]);

  if (!user || steps.length === 0 || alreadySeen) return null;

  const handleCallback = async (data) => {
    const { status } = data;
    if (status !== STATUS.FINISHED && status !== STATUS.SKIPPED) return;
    setRun(false);
    if (savedRef.current) return;
    savedRef.current = true;
    try {
      await wedflow.entities.User.update(user.id, {
        tours_seen: nextToursSeen(user.tours_seen, pageKey),
      });
      await refreshProfile();
    } catch (e) {
      console.error('Failed to persist tour completion', e);
    }
  };

  return (
    <Joyride
      steps={steps}
      run={run}
      continuous
      showSkipButton
      showProgress
      disableScrolling={false}
      locale={LOCALE}
      styles={{ options: { primaryColor: '#db2777', zIndex: 10000, textAlign: 'right' } }}
      callback={handleCallback}
    />
  );
}
```

- [ ] **Step 4: Wire PageTour into Layout and tag the nav**

In `src/Layout.jsx`:

Add the import near the other imports at the top (after the `WeddingSelector` import):

```jsx
import PageTour from '@/components/PageTour';
```

Tag the desktop nav element. The line currently reads:

```jsx
              <nav className="flex items-center gap-1">
```

Change it to:

```jsx
              <nav data-tour="main-nav" className="flex items-center gap-1">
```

Render the tour once. Find the top-level return's outermost `<div dir="rtl" ...>` and its matching closing `</div>` (the last line of the returned JSX). Immediately before that closing `</div>`, add:

```jsx
      <PageTour pageKey={currentPageName} />
```

- [ ] **Step 5: Tag the Dashboard elements**

In `src/pages/Dashboard.jsx`:

The KPI grid line currently reads:

```jsx
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
```

Change it to:

```jsx
      <div data-tour="dashboard-kpis" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
```

The `<QuickActions .../>` component cannot take `data-tour` directly, so wrap it. It currently reads:

```jsx
        <QuickActions
          onAddExpense={() => navigate(createPageUrl('Expenses'))}
          onAddGuest={() => navigate(createPageUrl('Guests'))}
          onMarkPayment={() => navigate(createPageUrl('Payments'))}
        />
```

Change it to:

```jsx
        <div data-tour="dashboard-quick-actions">
          <QuickActions
            onAddExpense={() => navigate(createPageUrl('Expenses'))}
            onAddGuest={() => navigate(createPageUrl('Guests'))}
            onMarkPayment={() => navigate(createPageUrl('Payments'))}
          />
        </div>
```

- [ ] **Step 6: Verify the Dashboard tour end-to-end (manual)**

Run the app (`npm run dev` / `run-local`). Then:
1. Ensure your profile's `tours_seen` does not yet include `Dashboard` (fresh column defaults to `{}`; if you've already run it, reset via SQL `update profiles set tours_seen='{}' where id=auth.uid();` or use the Settings replay button from Task 7 once built).
2. Load the Dashboard. Expected: after ~0.5s the tour starts on the navigation, with Hebrew buttons (הבא/דלג), RTL.
3. Click through to סיום (or דלג). Expected: tour closes.
4. Reload the Dashboard. Expected: tour does NOT re-appear.
5. Check the DB: `select tours_seen from profiles where id=auth.uid();` → includes `{"Dashboard": true}`.

- [ ] **Step 7: Run unit tests (regression) and commit**

Run: `npm run test:unit`
Expected: PASS (existing tests + `tours-seen`).

```bash
git add package.json package-lock.json src/lib/tours/tourSteps.js src/components/PageTour.jsx src/Layout.jsx src/pages/Dashboard.jsx
git commit -m "feat: add PageTour with react-joyride and Dashboard onboarding tour"
```

---

### Task 5: Guests page tour

**Files:**
- Modify: `src/lib/tours/tourSteps.js` (add `Guests` steps)
- Modify: `src/pages/Guests.jsx` (add `data-tour` attributes)

**Interfaces:**
- Consumes: `TOURS` shape from Task 4.
- Produces: `TOURS.Guests` steps array.

- [ ] **Step 1: Add the Guests steps**

In `src/lib/tours/tourSteps.js`, add a `Guests` key to the `TOURS` object (after `Dashboard`):

```js
  Guests: [
    {
      target: '[data-tour="guests-add"]',
      title: 'הוספת מוזמנים',
      content: 'לחצו כאן כדי להוסיף מוזמן חדש לרשימה.',
      disableBeacon: true,
    },
    {
      target: '[data-tour="guests-search"]',
      title: 'חיפוש וסינון',
      content: 'חפשו מוזמנים לפי שם או טלפון, וסננו לפי סטטוס, צד וקרבה.',
    },
    {
      target: '[data-tour="guests-table"]',
      title: 'רשימת המוזמנים',
      content: 'כאן מוצגים כל המוזמנים — אפשר לעדכן סטטוס הגעה, לערוך ולמחוק.',
    },
  ],
```

- [ ] **Step 2: Tag the Guests elements**

In `src/pages/Guests.jsx`:

The add button currently reads (around line 527):

```jsx
            onClick={() => setShowForm(true)}
```

That is on a `<Button ...>` element — add `data-tour="guests-add"` to that Button's opening tag. shadcn `Button` forwards unknown props to the DOM, so the attribute lands on the rendered `<button>`. Locate the `<Button` whose `onClick` opens the form and add the attribute, e.g.:

```jsx
          <Button
            data-tour="guests-add"
            onClick={() => setShowForm(true)}
```

The search input currently reads (around line 564-566):

```jsx
          <Input
            ...
            placeholder="חיפוש לפי שם או טלפון..."
```

Add `data-tour="guests-search"` to that `<Input`:

```jsx
          <Input
            data-tour="guests-search"
            ...
            placeholder="חיפוש לפי שם או טלפון..."
```

The results table Card currently reads (around line 647):

```jsx
      <Card className="overflow-hidden shadow-md">
```

Change it to:

```jsx
      <Card data-tour="guests-table" className="overflow-hidden shadow-md">
```

- [ ] **Step 3: Verify the Guests tour (manual)**

Run the app. Reset `Guests` tour if needed (Settings replay, Task 7, or SQL). Navigate to the Guests page. Expected: after ~0.5s a 3-step Hebrew tour highlights the add button, search, then table; completing it persists `{"Guests": true}` and it does not re-show on reload.

- [ ] **Step 4: Commit**

```bash
git add src/lib/tours/tourSteps.js src/pages/Guests.jsx
git commit -m "feat: add Guests page onboarding tour"
```

---

### Task 6: Checklist page tour

**Files:**
- Modify: `src/lib/tours/tourSteps.js` (add `Checklist` steps)
- Modify: `src/pages/Checklist.jsx` (add `data-tour` attributes)

**Interfaces:**
- Consumes: `TOURS` shape from Task 4.
- Produces: `TOURS.Checklist` steps array.

- [ ] **Step 1: Add the Checklist steps**

In `src/lib/tours/tourSteps.js`, add a `Checklist` key to `TOURS`:

```js
  Checklist: [
    {
      target: '[data-tour="checklist-progress"]',
      title: 'ההתקדמות שלכם',
      content: 'כאן תראו כמה מהמשימות כבר הושלמו מתוך כלל הצ׳ק ליסט.',
      disableBeacon: true,
    },
    {
      target: '[data-tour="checklist-add-group"]',
      title: 'הוספת קטגוריה',
      content: 'הוסיפו קטגוריות משלכם לצ׳ק ליסט לפי שלבי התכנון.',
    },
  ],
```

- [ ] **Step 2: Tag the Checklist elements**

In `src/pages/Checklist.jsx`:

The global progress Card currently reads (around line 203):

```jsx
      <Card className="p-6 bg-gradient-to-br from-sage/10 to-card shadow-md">
```

Change it to:

```jsx
      <Card data-tour="checklist-progress" className="p-6 bg-gradient-to-br from-sage/10 to-card shadow-md">
```

The "add group" trigger currently reads (around line 256):

```jsx
              onClick={() => setShowAddGroup(true)}
```

That is on the button that opens the add-group form. Add `data-tour="checklist-add-group"` to that element's opening tag. For example if it is a `<button ...>`:

```jsx
            <button
              data-tour="checklist-add-group"
              onClick={() => setShowAddGroup(true)}
```

(If it is a shadcn `<Button>`, the attribute still forwards to the DOM node.)

- [ ] **Step 3: Verify the Checklist tour (manual)**

Run the app. Reset `Checklist` tour if needed. Navigate to Checklist. Expected: a 2-step Hebrew tour highlights the progress card then the add-category button; completing it persists `{"Checklist": true}` and it does not re-show.

- [ ] **Step 4: Commit**

```bash
git add src/lib/tours/tourSteps.js src/pages/Checklist.jsx
git commit -m "feat: add Checklist page onboarding tour"
```

---

### Task 7: Settings "replay tours" button

**Files:**
- Modify: `src/pages/Settings.jsx`

**Interfaces:**
- Consumes: `user` + `refreshProfile` from `useWedding()` (Task 3); `wedflow.entities.User.update`.

- [ ] **Step 1: Pull `user` and `refreshProfile` from context**

In `src/pages/Settings.jsx`, the destructure currently reads:

```jsx
  const { activeWedding, activeWeddingId, refreshWeddings } = useWedding();
```

Change it to:

```jsx
  const { activeWedding, activeWeddingId, refreshWeddings, user, refreshProfile } = useWedding();
```

- [ ] **Step 2: Add replay state and handler**

Just after the existing `const [saved, setSaved] = useState(false);` line, add:

```jsx
  const [toursReset, setToursReset] = useState(false);

  const handleReplayTours = async () => {
    try {
      await wedflow.entities.User.update(user.id, { tours_seen: {} });
      await refreshProfile();
      setToursReset(true);
      setTimeout(() => setToursReset(false), 3000);
    } catch (e) {
      console.error('Failed to reset tours', e);
    }
  };
```

- [ ] **Step 3: Add the replay Card to the UI**

In the returned JSX, the outer container is `<div className="max-w-3xl mx-auto space-y-8">`. Add a new Card immediately before the `<DangerZone ... />` element (so it sits above the danger zone). Insert:

```jsx
      <Card className="shadow-md">
        <CardHeader>
          <CardTitle>מדריכי שימוש</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-4">
            אפסו את המדריכים כדי לראות שוב את סיורי ההיכרות בכל עמוד.
          </p>
          <Button type="button" variant="outline" onClick={handleReplayTours}>
            {toursReset ? 'המדריכים אופסו!' : 'הצג מדריכים מחדש'}
          </Button>
        </CardContent>
      </Card>
```

(`Card`, `CardHeader`, `CardTitle`, `CardContent`, and `Button` are already imported in this file.)

- [ ] **Step 4: Verify replay (manual)**

Run the app. Ensure at least one tour has been completed (e.g. Dashboard shows `{"Dashboard": true}`). Open Settings, click "הצג מדריכים מחדש". Expected: button text flips to "המדריכים אופסו!"; `select tours_seen from profiles where id=auth.uid();` returns `{}`. Navigate to Dashboard → the tour appears again.

- [ ] **Step 5: Run tests and commit**

Run: `npm run test:unit`
Expected: PASS.

```bash
git add src/pages/Settings.jsx
git commit -m "feat: add replay-tours button in Settings"
```

---

## Notes / Follow-ups (out of scope)

- Tours for Expenses, Payments, Vendors, SeatingPlan: each is just a new key in
  `TOURS` + `data-tour` attributes on that page — same pattern as Tasks 5/6.
- If deploying, apply migration `0015` to cloud Supabase via the `deploy` skill.
