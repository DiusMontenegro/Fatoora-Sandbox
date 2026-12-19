"use client";

import { CheckCircle2, Layers, UserRound } from "lucide-react";
import { useState, type FormEvent } from "react";

// React attaches the ref at commit, after hydrating the form's server HTML.
function markHydrated(main: HTMLElement | null) {
    if (main) main.dataset["hydrated"] = "true";
}

export function DesignMaxFixture() {
    const [name, setName] = useState("");
    const [submitted, setSubmitted] = useState(false);

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setSubmitted(true);
    }

    return (
        <main ref={markHydrated} className="min-h-screen">
            <header className="border-b border-(--color-border) px-(--space-page) py-4">
                <div className="mx-auto flex max-w-6xl items-center gap-3 text-sm">
                    <Layers aria-hidden="true" size={20} />
                    <span className="font-semibold">Design MAX</span>
                    <span className="border-l border-(--color-border) pl-3 text-(--color-muted)">Synthetic fixture</span>
                </div>
            </header>
            <section aria-labelledby="fixture-title" className="mx-auto max-w-4xl px-(--space-page) pt-12 pb-12 sm:pt-20">
                <h1 id="fixture-title" className="text-center text-4xl leading-tight font-semibold tracking-tight sm:text-5xl">
                    Confirm fixture details
                </h1>
                <p className="mx-auto mt-3 max-w-md text-center leading-relaxed text-(--color-muted)">
                    Use a sample display name to try the confirmation form.
                </p>

                <form onSubmit={handleSubmit} noValidate className="mx-auto mt-8 max-w-md rounded-(--radius-card) border border-(--color-border) bg-(--color-surface) p-6 shadow-(--shadow-card) sm:mt-10 sm:p-8">
                    <label className="mb-3 flex items-center gap-2 font-medium" htmlFor="fixture-name">
                        <UserRound aria-hidden="true" size={18} />
                        Display name
                    </label>
                    <input
                        id="fixture-name"
                        name="name"
                        value={name}
                        onChange={(event) => {
                            setName(event.target.value);
                            setSubmitted(false);
                        }}
                        required
                        minLength={2}
                        aria-describedby="fixture-feedback"
                        aria-invalid={submitted && name.length < 2}
                        className="w-full rounded-(--radius-control) border border-(--color-input-border) bg-(--color-inset) px-4 py-2.5 text-(--color-foreground) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
                    />
                    {!submitted && (
                        <p id="fixture-feedback" className="mt-3 text-sm text-(--color-muted)">
                            Enter at least two characters.
                        </p>
                    )}
                    {submitted && name.length < 2 && (
                        <p id="fixture-feedback" role="alert" className="mt-3 text-sm font-medium text-(--color-error)">
                            Display name must contain at least two characters.
                        </p>
                    )}
                    {submitted && name.length >= 2 && (
                        <p id="fixture-feedback" role="status" className="mt-3 flex items-center gap-2 text-sm font-medium">
                            <CheckCircle2 aria-hidden="true" size={16} className="shrink-0" />
                            Synthetic fixture details confirmed.
                        </p>
                    )}
                    <button
                        type="submit"
                        disabled={name.length === 0}
                        className="mt-6 min-h-11 w-full cursor-pointer rounded-(--radius-control) bg-(--color-accent) px-5 py-2 font-medium text-(--color-accent-foreground) enabled:hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) disabled:cursor-not-allowed disabled:bg-(--color-inset) disabled:text-(--color-muted)">
                        Confirm
                    </button>
                </form>
            </section>
        </main>
    );
}
