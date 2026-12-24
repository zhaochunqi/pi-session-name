import test from "node:test";
import assert from "node:assert/strict";
import sessionName, { cleanTitle, derivedName, namingInput, stateOf, textOf } from "./index.ts";

const TITLE_REPLY = {
	stopReason: "stop",
	content: [{ type: "text", text: "修 rex-dispatch 触发问题\n" }],
	provider: "magpie",
	model: "group/personal",
	responseModel: "group/personal",
	usage: { input: 40, output: 8, cacheRead: 0, cacheWrite: 0, totalTokens: 48 },
};

function message(role: string, content: string) {
	return { type: "message", message: { role, content: [{ type: "text", text: content }] } };
}

function harness({
	name = "",
	entries = [],
	sessionFile = "/tmp/session.jsonl" as string | null,
	reply = TITLE_REPLY,
	fail = false,
	model = { provider: "magpie", id: "group/personal" },
}: {
	name?: string;
	entries?: unknown[];
	sessionFile?: string | null;
	reply?: unknown;
	fail?: boolean;
	model?: { provider: string; id: string };
} = {}) {
	const handlers = new Map<string, Function>();
	const commands = new Map<string, Function>();
	const appended: Array<{ customType: string; data: unknown }> = [];
	const usage: unknown[] = [];
	const notifications: string[] = [];
	const calls: Array<{ model: unknown; context: any; options: any }> = [];
	const branch: unknown[] = [...entries];
	let currentName = name;
	const pi = {
		on(event: string, handler: Function) {
			handlers.set(event, handler);
		},
		registerCommand(event: string, options: { handler: Function }) {
			commands.set(event, options.handler);
		},
		appendEntry(customType: string, data: unknown) {
			appended.push({ customType, data });
		},
		appendUsage(record: unknown) {
			usage.push(record);
		},
		setSessionName(value: string) {
			currentName = value;
		},
		getSessionName() {
			return currentName;
		},
	};
	const ctx = {
		hasUI: true,
		model,
		modelRegistry: {
			streamSimple(selected: unknown, context: unknown, options: unknown) {
				calls.push({ model: selected, context, options });
				return {
					async result() {
						if (fail) {
							throw new Error("provider down");
						}
						return reply;
					},
				};
			},
		},
		sessionManager: {
			getSessionFile: () => sessionFile,
			getSessionId: () => "session-1",
			getEntries: () => branch,
			getBranch: () => branch,
		},
		ui: {
			notify(text: string) {
				notifications.push(text);
			},
		},
	};
	sessionName(pi as never);
	return {
		handlers,
		commands,
		appended,
		usage,
		notifications,
		calls,
		ctx,
		get name() {
			return currentName;
		},
		setName(value: string) {
			currentName = value;
		},
		async start() {
			await handlers.get("session_start")?.({ reason: "startup" }, ctx);
		},
		async prompt(text: string) {
			branch.push(message("user", text));
			await handlers.get("before_agent_start")?.({ messageType: "user", prompt: text }, ctx);
		},
		async settle(aborted = false) {
			await handlers.get("agent_settled")?.({ aborted }, ctx);
		},
		async command(text: string) {
			await commands.get("auto-name")?.("", ctx);
		},
	};
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("derivedName takes the first line, one spaced, cut to the limit", () => {
	assert.equal(derivedName("  fix   the   build \nsecond line"), "fix the build");
	assert.equal(derivedName("\n\n  你好   世界  "), "你好 世界");
	assert.equal(derivedName("   "), undefined);
	assert.equal(derivedName("abcdefghij", 5), "abcd…");
	assert.equal(derivedName("a\u001b[31mb"), "a [31mb");
});

test("cleanTitle keeps a title line and drops wrapping", () => {
	assert.equal(cleanTitle('"修 rex-dispatch 触发"\nignored'), "修 rex-dispatch 触发");
	assert.equal(cleanTitle("## Add session name!"), "Add session name");
	assert.equal(cleanTitle("   "), undefined);
	assert.equal(cleanTitle("x".repeat(80), 10), "xxxxxxxxx…");
});

test("namingInput keeps the first and latest task prompts, skipping greetings", () => {
	const entries = [
		message("user", "hi"),
		message("user", "fix the flaky test"),
		message("assistant", "ok"),
		message("user", "and rename the suite"),
	] as never[];
	const input = namingInput(entries, 100);
	assert.match(input, /fix the flaky test/);
	assert.match(input, /and rename the suite/);
	assert.doesNotMatch(input, /\bhi\b/);
	assert.ok(input.length <= 100);
	assert.equal(namingInput([message("user", "hello")] as never[]), "");
});

test("textOf and stateOf read both shapes", () => {
	assert.equal(textOf("plain"), "plain");
	assert.equal(textOf([{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }]), "a\nb");
	assert.deepEqual(
		stateOf([
			{ type: "custom", customType: "session-name", data: { auto: "first" } },
			{ type: "custom", customType: "other", data: { auto: "ignored" } },
			{ type: "custom", customType: "session-name", data: { auto: "second", done: true } },
		] as never[]),
		{ auto: "second", done: true },
	);
});

test("first prompt names the session before the model answers", async () => {
	const h = harness();
	await h.start();
	await h.prompt("帮我排查 rex-dispatch 为什么不会自动触发");
	assert.equal(h.name, "帮我排查 rex-dispatch 为什么不会自动触发");
	assert.deepEqual(h.appended.at(-1), { customType: "session-name", data: { auto: h.name } });
	assert.equal(h.calls.length, 0);
});

test("greetings do not become names; the next real prompt does", async () => {
	const h = harness();
	await h.start();
	await h.prompt("hi");
	assert.equal(h.name, "");
	await h.prompt("Add a session name extension");
	assert.equal(h.name, "Add a session name extension");
});

test("settle replaces the derived name with a model title and records usage", async () => {
	const h = harness();
	await h.start();
	await h.prompt("帮我排查 rex-dispatch 为什么不会自动触发");
	await h.settle();
	await flush();
	assert.equal(h.calls.length, 1);
	assert.deepEqual(h.calls[0].model, h.ctx.model);
	const sent = JSON.stringify(h.calls[0].context);
	assert.match(sent, /rex-dispatch/);
	assert.equal(h.name, "修 rex-dispatch 触发问题");
	assert.deepEqual(h.appended.at(-1), {
		customType: "session-name",
		data: { auto: "修 rex-dispatch 触发问题", done: true },
	});
	assert.equal(h.usage.length, 1);
	assert.match(JSON.stringify(h.usage[0]), /group\/personal/);
});

test("the title call uses the session model, so it stays on the session channel", async () => {
	const h = harness({ model: { provider: "magpie", id: "group/pi-company" } });
	await h.start();
	await h.prompt("Add session naming");
	await h.settle();
	await flush();
	assert.deepEqual(h.calls[0].model, { provider: "magpie", id: "group/pi-company" });
});

test("a session that already has a name is never touched", async () => {
	const h = harness({ name: "FixTests-01" });
	await h.start();
	await h.prompt("Add session naming");
	await h.settle();
	await flush();
	assert.equal(h.name, "FixTests-01");
	assert.equal(h.calls.length, 0);
});

test("a name set by the user while the title request ran wins", async () => {
	const h = harness();
	await h.start();
	await h.prompt("Add session naming");
	const settling = h.settle();
	h.setName("my own name");
	await settling;
	await flush();
	assert.equal(h.name, "my own name");
	assert.deepEqual(h.appended.at(-1), {
		customType: "session-name",
		data: { auto: "Add session naming", done: true },
	});
});

test("a failed title keeps the derived name and is not retried", async () => {
	const h = harness({ fail: true });
	await h.start();
	await h.prompt("Add session naming");
	await h.settle();
	await flush();
	await h.settle();
	await flush();
	assert.equal(h.name, "Add session naming");
	assert.equal(h.calls.length, 1);
	assert.deepEqual(h.appended.at(-1), {
		customType: "session-name",
		data: { auto: "Add session naming", done: true },
	});
});

test("an ephemeral session is left unnamed", async () => {
	const h = harness({ sessionFile: null });
	await h.start();
	await h.prompt("Add session naming");
	await h.settle();
	await flush();
	assert.equal(h.name, "");
	assert.equal(h.calls.length, 0);
});

test("resume keeps our derived name and still runs the upgrade once", async () => {
	const entries = [
		{ type: "custom", customType: "session-name", data: { auto: "Add session naming" } },
		message("user", "Add session naming"),
	] as never[];
	const h = harness({ name: "Add session naming", entries });
	await h.start();
	await h.prompt("Add session naming");
	assert.equal(h.name, "Add session naming");
	await h.settle();
	await flush();
	assert.equal(h.name, "修 rex-dispatch 触发问题");
});

test("a resumed session whose name was changed by the user is done", async () => {
	const entries = [
		{ type: "custom", customType: "session-name", data: { auto: "Add session naming" } },
		message("user", "Add session naming"),
	] as never[];
	const h = harness({ name: "renamed by hand", entries });
	await h.start();
	await h.prompt("Add session naming");
	await h.settle();
	await flush();
	assert.equal(h.name, "renamed by hand");
	assert.equal(h.calls.length, 0);
});

test("/auto-name regenerates the title from context", async () => {
	const entries = [message("user", "Add session naming")] as never[];
	const h = harness({ name: "old name", entries });
	await h.start();
	await h.command("");
	assert.equal(h.name, "修 rex-dispatch 触发问题");
	assert.match(h.notifications.at(-1) ?? "", /Session named/);
});
