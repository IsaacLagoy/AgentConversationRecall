import { chat } from '#lib/chat.svelte.js';
import type { SummaryItem } from '#lib/summary.svelte.js';

export type Card = { question: string; answer: string; concept?: string; source?: number };
type SavedReview = { cards: Card[]; savedAt: number; dueAt: number };

const STORAGE_KEY = 'convorecall.review';

// Quiz built from the key points once the learner says they feel ready
export const quiz = $state({
	cards: [] as Card[],
	loading: false,
	// true = recalled, false = missed, null = not answered yet
	results: [] as (boolean | null)[],
	// Self-rated confidence (1-5) given before the quiz, compared with the score afterwards
	confidence: null as number | null
});

// Bumped on every new or abandoned quiz so stale card loads are ignored
let quizRun = 0;

// In-flight card requests keyed by key point id so a card is never requested twice
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping only, nothing renders from it
const pending = new Map<number, Promise<void>>();

// Make the key point's flashcard unless it already has one or one is on the way
export function ensureCard(point: SummaryItem) {
	if (point.card) return Promise.resolve();
	let job = pending.get(point.id);
	if (!job) {
		job = makeCard(point).finally(() => pending.delete(point.id));
		pending.set(point.id, job);
	}
	return job;
}

async function makeCard(point: SummaryItem) {
	try {
		const res = await fetch('/api/summarize', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				mode: 'flashcards',
				highlight: `${point.concept}: ${point.content}`,
				messages: $state.snapshot(chat.messages),
				summary: []
			})
		});
		if (!res.ok) throw new Error(`Flashcard failed with ${res.status}`);
		const { content, answer } = await res.json();
		point.card = { question: content, answer };
	} catch (err) {
		// Left without a card so the next quiz tries again
		console.error(err);
	}
}

// Points must be the live summary items so generated cards are saved on them
export async function buildQuiz(points: SummaryItem[], confidence: number) {
	const run = ++quizRun;
	quiz.loading = true;
	quiz.confidence = confidence;
	await Promise.all(points.map(ensureCard));
	// A quiz left while its cards were loading must not start once they arrive
	if (run !== quizRun) return;
	const cards = points.flatMap((p) =>
		p.card ? [{ ...p.card, concept: p.concept, source: p.source }] : []
	);
	startQuiz(cards, confidence);
}

export function startQuiz(cards: Card[], confidence: number | null) {
	quiz.cards = cards;
	quiz.results = cards.map(() => null);
	quiz.confidence = confidence;
	quiz.loading = false;
}

export function resetQuiz() {
	quizRun++;
	startQuiz([], null);
}

// Spaced review: keep the cards in this browser and remind the learner when they are due
export function scheduleReview(cards: Card[], delayMs: number) {
	const saved: SavedReview = { cards, savedAt: Date.now(), dueAt: Date.now() + delayMs };
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
	} catch {
		return false;
	}
	// Not awaited: an unanswered permission prompt must not hold up the confirmation
	if ('Notification' in window && Notification.permission === 'default') {
		Notification.requestPermission();
	}
	// Browsers only run timers while the page is open, so later reminders show as a banner on return
	setTimeout(() => {
		if ('Notification' in window && Notification.permission === 'granted') {
			new Notification('Time to review', {
				body: `${cards.length} flashcards are ready for review.`
			});
		}
	}, delayMs);
	return true;
}

export function savedReview(): SavedReview | null {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		return raw ? (JSON.parse(raw) as SavedReview) : null;
	} catch {
		return null;
	}
}

export function clearReview() {
	try {
		localStorage.removeItem(STORAGE_KEY);
	} catch {
		// Storage can be unavailable in private windows; nothing to clear then
	}
}
