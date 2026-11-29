<script lang="ts">
	import Chat from '#lib/components/Chat.svelte';
	import Quiz from '#lib/components/Quiz.svelte';
	import { chat } from '#lib/chat.svelte.js';
	import { summary, addToSummary, type SummaryItem } from '#lib/summary.svelte.js';
	import {
		quiz,
		buildQuiz,
		ensureCard,
		startQuiz,
		savedReview,
		clearReview,
		resetQuiz,
		type Card
	} from '#lib/review.svelte.js';

	// Final prototype: key points first, flashcards once the learner feels ready (Phase 6 findings)
	const points = $derived(summary.items.filter((i) => i.mode === 'keypoints'));
	const ready = $derived(points.filter((p) => !p.loading));

	let tab = $state<'points' | 'quiz'>('points');
	let confidence = $state<number | null>(null);
	let dialog = $state<HTMLDialogElement>();
	let step = $state<'rate' | 'confirm' | 'leave'>('rate');
	let focus = $state<{ index: number; text: string } | null>(null);
	let hovered = $state<number | null>(null);
	let review = $state<ReturnType<typeof savedReview>>(null);

	const due = $derived(review !== null && review.dueAt <= Date.now());
	const midQuiz = $derived(quiz.loading || quiz.results.some((r) => r === null));
	// Hide the chat while cards are being answered so recall comes from memory, not the screen
	const hideChat = $derived(tab === 'quiz' && midQuiz);

	$effect(() => {
		review = savedReview();
		// Re-check every 30 s so a demo reminder turns into a banner without reloading
		const timer = setInterval(() => (review = savedReview()), 30_000);
		return () => clearInterval(timer);
	});

	// Leaving or finishing a quiz empties it, so fall back to the key points
	$effect(() => {
		if (tab === 'quiz' && !quiz.loading && !quiz.cards.length) tab = 'points';
	});

	// Each key point gets its flashcard in the background so the quiz can start right away
	async function add(text: string, source?: number) {
		const point = await addToSummary(text, 'keypoints', { source, verify: true });
		if (point) ensureCard(point);
	}

	// Evidence is marked in the chat only while its key point or card is hovered
	function showSource(index: number | undefined, text: string) {
		focus = index === undefined ? null : { index, text };
	}

	function clearSource() {
		focus = null;
	}

	function openQuizPrompt() {
		if (!ready.length) return;
		confidence = null;
		step = 'rate';
		dialog?.showModal();
	}

	// Low confidence gets one nudge to keep studying before the quiz starts
	function takeQuiz() {
		if (confidence === null) return;
		if (step === 'rate' && confidence <= 3) {
			step = 'confirm';
			return;
		}
		dialog?.close();
		tab = 'quiz';
		buildQuiz(ready, confidence);
	}

	// Leaving mid-quiz asks first, and leaving always drops the quiz back to the no-quiz state
	function openPointsTab() {
		if (tab !== 'quiz') return;
		if (midQuiz) {
			step = 'leave';
			dialog?.showModal();
		} else leaveQuiz();
	}

	function leaveQuiz() {
		dialog?.close();
		clearSource();
		resetQuiz();
		tab = 'points';
	}

	// A quiz already underway just switches tabs, otherwise ask for confidence first
	function openQuizTab() {
		if (quiz.loading || quiz.cards.length) tab = 'quiz';
		else openQuizPrompt();
	}

	function startDueReview() {
		if (!review) return;
		startQuiz(review.cards, null);
		clearReview();
		review = null;
		tab = 'quiz';
	}

	// Web sources behind a key point: the ones cited inside the highlight, else all of its message's
	function sourcesOf(p: SummaryItem) {
		const all = p.source === undefined ? undefined : chat.messages[p.source]?.sources;
		if (!all?.length) return [];
		const cited = [...p.highlight.matchAll(/\[(\d+)\]/g)]
			.map((m) => Number(m[1]))
			.filter((n) => n >= 1 && n <= all.length);
		const numbers = cited.length ? [...new Set(cited)] : all.map((_, i) => i + 1);
		return numbers.map((n) => ({ n, ...all[n - 1] }));
	}

	function host(url: string) {
		try {
			return new URL(url).hostname.replace(/^www\./, '');
		} catch {
			return url;
		}
	}

	function sourceOfCard(card: Card | null) {
		if (!card) return clearSource();
		const point = points.find((p) => p.source === card.source && p.concept === card.concept);
		showSource(card.source, point?.highlight ?? '');
	}
</script>

<main class="flex h-screen flex-col">
	<header class="flex items-baseline gap-3 border-b px-6 py-3">
		<h1 class="text-xl font-bold">Recal<span class="text-violet-600">Lab</span></h1>
	</header>

	<div class="grid min-h-0 flex-1 grid-cols-2 gap-6 p-4">
		<div class="relative h-full min-h-0">
			<div
				class={['h-full transition', hideChat && 'pointer-events-none blur-md select-none']}
				inert={hideChat}
			>
				<Chat onAdd={add} onHover={(i) => (hovered = i)} {focus} tutor />
			</div>
			{#if hideChat}
				<div class="absolute inset-0 flex items-center justify-center">
					<p class="rounded-full bg-white px-4 py-2 text-sm font-medium shadow">
						Chat hidden during the quiz. Answer from memory.
					</p>
				</div>
			{/if}
		</div>

		<section class="flex min-h-0 flex-col border-l pl-6">
			{#if due && review}
				<div
					class="mb-3 flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm"
				>
					<span
						><strong>Review due:</strong>
						{review.cards.length} flashcards from {new Date(
							review.savedAt
						).toLocaleDateString()}</span
					>
					<button
						class="rounded-full bg-amber-500 px-3 py-1 font-medium text-white"
						onclick={startDueReview}>Start review</button
					>
				</div>
			{:else if review}
				<p class="mb-3 text-xs text-gray-500">
					Next review: {new Date(review.dueAt).toLocaleString([], {
						weekday: 'short',
						hour: '2-digit',
						minute: '2-digit'
					})}
				</p>
			{/if}

			<div class="mb-4 flex gap-1 rounded-full bg-gray-100 p-1 text-sm" role="tablist">
				<button
					role="tab"
					aria-selected={tab === 'points'}
					class={[
						'flex-1 rounded-full px-4 py-1.5',
						tab === 'points' && 'bg-white font-semibold shadow-sm'
					]}
					onclick={openPointsTab}>Key points</button
				>
				<button
					role="tab"
					aria-selected={tab === 'quiz'}
					disabled={!ready.length && !quiz.cards.length}
					title={ready.length || quiz.cards.length ? '' : 'Add a key point to unlock the quiz'}
					class={[
						'flex-1 rounded-full px-4 py-1.5 disabled:text-gray-400',
						tab === 'quiz' && 'bg-white font-semibold shadow-sm'
					]}
					onclick={openQuizTab}>Quiz</button
				>
			</div>

			{#if tab === 'points'}
				<div class="flex min-h-0 flex-1 flex-col">
					<div class="flex-1 overflow-y-auto">
						<!-- Same dot list as the tested bullet condition -->
						<ul class="flex list-disc flex-col gap-1 pl-5">
							{#each points as p (p.id)}
								<li>
									<button
										type="button"
										disabled={p.loading}
										class={[
											'-mx-2 block w-full cursor-default rounded-lg px-2 py-1 text-left transition-colors outline-none hover:bg-gray-50 focus-visible:bg-gray-50 focus-visible:outline-2 focus-visible:outline-violet-500',
											hovered !== null &&
												p.source === hovered &&
												'bg-amber-50 ring-1 ring-amber-300'
										]}
										onmouseenter={() => !p.loading && showSource(p.source, p.highlight)}
										onmouseleave={clearSource}
										onfocus={() => !p.loading && showSource(p.source, p.highlight)}
										onblur={clearSource}
									>
										{#if p.loading}
											<span class="text-gray-400 italic"
												>Summarizing and checking against the chat…</span
											>
										{:else}
											<span class="font-semibold">{p.concept}</span>
											<span class="text-gray-700"> — {p.content}</span>
											{#if p.check && !p.check.supported}
												<span class="mt-0.5 block text-xs text-amber-700"
													>⚠ May not match the chat: {p.check.issue}</span
												>
											{/if}
										{/if}
									</button>
									{#if !p.loading}
										{@const sources = sourcesOf(p)}
										{#if sources.length}
											<p class="flex flex-wrap gap-x-2 text-xs text-gray-500">
												Sources:
												{#each sources as s (s.url)}
													<!-- External web source, not an app route -->
													<!-- eslint-disable svelte/no-navigation-without-resolve -->
													<a
														href={s.url}
														title={s.title}
														target="_blank"
														rel="noopener noreferrer"
														class="text-violet-700 underline">[{s.n}] {host(s.url)}</a
													>
													<!-- eslint-enable svelte/no-navigation-without-resolve -->
												{/each}
											</p>
										{/if}
									{/if}
								</li>
							{/each}
						</ul>

						{#if !points.length}
							<p class="text-gray-400">Highlight text in the chat and click “Add to summary”.</p>
						{/if}
					</div>

					{#if ready.length}
						<p class="mt-1 text-xs text-gray-400">
							Hover over or tab to a key point to see where it came from in the chat.
						</p>
					{/if}

					<div class="mt-4 flex items-center justify-between gap-3 rounded-xl bg-gray-50 p-4">
						<p class="text-sm font-semibold">
							{ready.length ? 'Ready for quiz?' : 'Add at least one key point for quiz.'}
						</p>
						<button
							class="rounded-full bg-violet-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
							disabled={!ready.length}
							onclick={openQuizPrompt}>Quiz me</button
						>
					</div>
				</div>
			{:else}
				<div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
					<Quiz onSourceHover={sourceOfCard} />
				</div>
			{/if}
		</section>
	</div>

	<dialog
		bind:this={dialog}
		class="m-auto w-full max-w-sm rounded-2xl p-6 shadow-xl backdrop:bg-black/40"
	>
		{#if step === 'rate'}
			<p class="font-semibold">How well do you know this now?</p>
			<div class="mt-3 flex gap-2" role="radiogroup" aria-label="Confidence from 1 to 5">
				{#each [1, 2, 3, 4, 5] as n (n)}
					<button
						role="radio"
						aria-checked={confidence === n}
						class={[
							'h-9 w-9 rounded-full border text-sm',
							confidence === n ? 'border-violet-600 bg-violet-600 text-white' : 'bg-white'
						]}
						onclick={() => (confidence = n)}>{n}</button
					>
				{/each}
			</div>
			<p class="mt-2 text-xs text-gray-500">1 = not at all · 5 = very well</p>
			<div class="mt-5 flex items-center justify-end gap-3">
				<button class="text-sm text-gray-500 underline" onclick={() => dialog?.close()}
					>Cancel</button
				>
				<button
					class="rounded-full bg-violet-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
					disabled={confidence === null}
					onclick={takeQuiz}>Take quiz</button
				>
			</div>
		{:else if step === 'leave'}
			<p class="font-semibold">Leave the quiz?</p>
			<p class="mt-1 text-sm text-gray-600">Your progress on this quiz will be lost.</p>
			<div class="mt-5 flex justify-end gap-3">
				<button class="rounded-full border px-4 py-2 text-sm" onclick={() => dialog?.close()}
					>Stay in quiz</button
				>
				<button
					class="rounded-full bg-violet-600 px-4 py-2 text-sm font-medium text-white"
					onclick={leaveQuiz}>Leave quiz</button
				>
			</div>
		{:else}
			<p class="font-semibold">We recommend at least a 4 confidence before taking the quiz.</p>
			<div class="mt-5 flex justify-end gap-3">
				<button class="rounded-full border px-4 py-2 text-sm" onclick={() => dialog?.close()}
					>Keep studying</button
				>
				<button
					class="rounded-full bg-violet-600 px-4 py-2 text-sm font-medium text-white"
					onclick={takeQuiz}>Quiz me</button
				>
			</div>
		{/if}
	</dialog>
</main>
