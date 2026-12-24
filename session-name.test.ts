import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sessionName, {
	channelOf,
	cleanTitle,
	defaultConfig,
	derivedName,
	loadConfig,
	namingInput,
	stateOf,
	textOf,
	titleModel,
} from "./index.ts";

const TITLE_REPLY = {
	stopReason: "stop",
	content: [{ type: "text", text: "rex-dispatch 自动触发缺失\n" }],
	provider: "magpie",
	model: "group/personal",
	responseModel: "group/personal",
	usage: { input: 40, output: 8, cacheRead: 0, cacheWrite: 0, totalTokens: 48 },
};

function message(role: string, content: string) {
	return { type: "message", message: { role, content: [{ type: "text", text: content }] } };
}

function configFile(contents: unknown): { path: string; cleanup: () => void } {
	const dir = mkdtempSync(join(tmpdir(), "session-name-"));
	const path = join(dir, "session-name.json");
	writeFileSync(path, JSON.stringify(contents));
	return { path, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function harness({
	name = "",
	entries = [],
	sessionFile = "/tmp/session.jsonl" as string | null,
	reply = TITLE_REPLY,
	fail = false,
	model = { provider: "magpie", id: "group/personal" },
	configPath,
	missingModels = [],
	defer = false,
}: {
	name?: string;
	entries?: unknown[];
	sessionFile?: string | null;
	reply?: unknown;
	fail?: boolean;
	model?: { provider: string; id: string };
	configPath?: string;
	missingModels?: string[];
	defer?: boolean;
} = {}) {
	const handlers = new Map<string, Function>();
	const commands = new Map<string, Function>();
	const appended: Array<{ customType: string; data: unknown }> = [];
	const usage: unknown[] = [];
	const notifications: string[] = [];
	const calls: Array<{ model: any; context: any; options: any }> = [];
	const branch: unknown[] = [...entries];
	let currentName = name;
	let release: () => void = () => {};
	const gate = defer ? new Promise<void>((resolve) => { release = resolve; }) : undefined;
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
		cwd: "/tmp/home-repo",
		model,
		modelRegistry: {
			find(provider: string, id: string) {
				if (missingModels.includes(`${provider}/${id}`)) {
					return undefined;
				}
				return { provider, id };
			},
			streamSimple(selected: unknown, context: unknown, options: unknown) {
				calls.push({ model: selected, context, options });
				return {
					async result() {
						if (gate) {
							await gate;
						}
						if (fail) {
							throw new Error("provider down");
						}
						return reply;
					},
				};
			},
		},
		sessionManager: {
			getSessionFile: () => sessionFile ?? undefined,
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
	sessionName(pi as never, configPath ? { configPath } : {});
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
		release() {
			release();
		},
		async start() {
			await handlers.get("session_start")?.({ reason: "startup" }, ctx);
		},
		async prompt(text: string) {
			branch.push(message("user", text));
			await handlers.get("before_agent_start")?.({ messageType: "user", prompt: text }, ctx);
		},
		async command() {
			await commands.get("auto-name")?.("", ctx);
		},
	};
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("derivedName keeps a first sentence, drops trailing punctuation, cuts long names", () => {
	assert.equal(derivedName("  fix   the   build \nsecond line"), "fix the build");
	assert.equal(derivedName("\n\n  你好   世界  "), "你好 世界");
	assert.equal(derivedName("   "), undefined);
	assert.equal(derivedName("fix the flaky test. Then run the suite"), "fix the flaky test");
	const long = derivedName("cms 的问题有了反馈: 我之前提出创建失败的问题: 云监控 2.0 创建了 1 个 workspace");
	assert.equal(long, "cms 的问题有了反馈: 我之前提出创建失败的问题: 云监控 2.0 创建了…");
	assert.ok(Array.from(long ?? "").length <= 41);
	assert.equal(derivedName("fix the flaky integration test in the billing module today", 24), "fix the flaky…");
	assert.equal(derivedName("a\u001b[31mb"), "a [31mb");
});

test("cleanTitle keeps a title line and drops wrapping", () => {
	assert.equal(cleanTitle('"修 rex-dispatch 触发"\nignored'), "修 rex-dispatch 触发");
	assert.equal(cleanTitle("## Add session name!"), "Add session name");
	assert.equal(cleanTitle("Title: rex-dispatch pane naming"), "rex-dispatch pane naming");
	assert.equal(cleanTitle("   "), undefined);
	assert.equal(cleanTitle("x".repeat(80), 10), "xxxxxxxxx…");
});

test("namingInput keeps the prompts and the latest answer", () => {
	const entries = [
		message("user", "hi"),
		message("user", "fix the flaky test"),
		message("assistant", "the mock counter was shared"),
		message("user", "and rename the suite"),
	] as never[];
	const input = namingInput(entries, 200);
	assert.match(input, /User: fix the flaky test/);
	assert.match(input, /User: and rename the suite/);
	assert.match(input, /Assistant: the mock counter was shared/);
	assert.doesNotMatch(input, /\bhi\b/);
	assert.ok(input.length <= 200);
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

test("first prompt names the session at once, then the title follows", async () => {
	const h = harness({ defer: true });
	await h.start();
	await h.prompt("帮我排查 rex-dispatch 为什么不会自动触发");
	// The derived name lands before the model answers, so an interrupted turn is still named.
	assert.equal(h.name, "帮我排查 rex-dispatch 为什么不会自动触发");
	assert.deepEqual(h.appended.at(-1), { customType: "session-name", data: { auto: h.name } });
	await flush();
	// Still the derived name while the title request is in flight.
	assert.equal(h.name, "帮我排查 rex-dispatch 为什么不会自动触发");
	h.release();
	await flush();
	assert.equal(h.name, "rex-dispatch 自动触发缺失");
	assert.equal(h.calls.length, 1);
	const payload = JSON.stringify(h.calls[0].context);
	assert.match(payload, /Repository: home-repo/);
	assert.match(payload, /Placeholder name: 帮我排查/);
	assert.match(payload, /rex-dispatch/);
});

test("greetings do not become names; the next real prompt does", async () => {
	const h = harness({ defer: true });
	await h.start();
	await h.prompt("hi");
	assert.equal(h.name, "");
	assert.equal(h.calls.length, 0);
	await h.prompt("Add a session name extension");
	assert.equal(h.name, "Add a session name extension");
});

test("the title call uses the session model, so it stays on the session channel", async () => {
	const h = harness({ model: { provider: "magpie", id: "group/pi-company" } });
	await h.start();
	await h.prompt("Add session naming");
	await flush();
	assert.deepEqual(h.calls[0].model, { provider: "magpie", id: "group/pi-company" });
});

test("a session that already has a name is never touched", async () => {
	const h = harness({ name: "FixTests-01" });
	await h.start();
	await h.prompt("Add session naming");
	await flush();
	assert.equal(h.name, "FixTests-01");
	assert.equal(h.calls.length, 0);
});

test("a name set by the user while the title request ran wins", async () => {
	const h = harness({ defer: true });
	await h.start();
	await h.prompt("Add session naming");
	h.setName("my own name");
	h.release();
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
	await flush();
	await h.prompt("Add session naming again");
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
	await flush();
	assert.equal(h.name, "rex-dispatch 自动触发缺失");
	assert.equal(h.calls.length, 1);
});

test("a resumed session whose name was changed by the user is done", async () => {
	const entries = [
		{ type: "custom", customType: "session-name", data: { auto: "Add session naming" } },
		message("user", "Add session naming"),
	] as never[];
	const h = harness({ name: "renamed by hand", entries });
	await h.start();
	await h.prompt("Add session naming");
	await flush();
	assert.equal(h.name, "renamed by hand");
	assert.equal(h.calls.length, 0);
});

test("/auto-name regenerates the title from context", async () => {
	const entries = [message("user", "Add session naming")] as never[];
	const h = harness({ name: "old name", entries });
	await h.start();
	await h.command();
	assert.equal(h.name, "rex-dispatch 自动触发缺失");
	assert.match(h.notifications.at(-1) ?? "", /Session named/);
});

test("channelOf and titleModel pick a model per channel and guard personal", () => {
	assert.equal(channelOf({ provider: "magpie", id: "group/pi-company" }), "company");
	assert.equal(channelOf({ provider: "magpie", id: "group/personal" }), "personal");
	assert.equal(channelOf(undefined), "personal");
	const config = { ...defaultConfig, model: "magpie/group/daily", personalModel: "magpie/api-local/local-deepseek-flash" };
	assert.equal(titleModel(config, "personal"), "magpie/api-local/local-deepseek-flash");
	assert.equal(titleModel(config, "company"), "magpie/group/daily");
	assert.equal(titleModel({ ...config, companyModel: "magpie/group/pi-company" }, "company"), "magpie/group/pi-company");
	// A personal session never takes a company model, even when configured.
	assert.equal(titleModel({ ...config, personalModel: "magpie/group/pi-company" }, "personal"), null);
	assert.equal(titleModel({ ...defaultConfig, model: "magpie/group/company" }, "personal"), null);
	assert.equal(titleModel({ ...defaultConfig }, "personal"), null);
});

test("loadConfig reads a file, keeps defaults on bad values, warns on unknown keys", () => {
	const good = configFile({
		mode: "heuristic",
		model: "magpie/group/daily",
		personalModel: null,
		maxLength: 30,
		notify: true,
	});
	try {
		const { config, warnings } = loadConfig(good.path);
		assert.deepEqual(warnings, []);
		assert.equal(config.mode, "heuristic");
		assert.equal(config.model, "magpie/group/daily");
		assert.equal(config.maxLength, 30);
		assert.equal(config.notify, true);
	} finally {
		good.cleanup();
	}
	const bad = configFile({ mode: "always", model: "no-slash", maxLength: 0, notify: "yes", extra: 1 });
	try {
		const { config, warnings } = loadConfig(bad.path);
		assert.deepEqual(config, defaultConfig);
		assert.equal(warnings.length, 5);
	} finally {
		bad.cleanup();
	}
	const missing = loadConfig("/tmp/definitely-not-here/session-name.json");
	assert.deepEqual(missing.config, defaultConfig);
	assert.deepEqual(missing.warnings, []);
});

test("a configured personal title model is used and its answer becomes the name", async () => {
	const cfg = configFile({ personalModel: "magpie/api-local/local-deepseek-flash", notify: true });
	try {
		const h = harness({ configPath: cfg.path });
		await h.start();
		await h.prompt("Add session naming");
		await flush();
		assert.deepEqual(h.calls[0].model, { provider: "magpie", id: "api-local/local-deepseek-flash" });
		assert.equal(h.name, "rex-dispatch 自动触发缺失");
		assert.match(h.notifications.at(-1) ?? "", /Session named/);
	} finally {
		cfg.cleanup();
	}
});

test("a company title model is ignored in a personal session", async () => {
	const cfg = configFile({ personalModel: "magpie/group/pi-company" });
	try {
		const h = harness({ configPath: cfg.path });
		await h.start();
		await h.prompt("Add session naming");
		await flush();
		assert.deepEqual(h.calls[0].model, { provider: "magpie", id: "group/personal" });
	} finally {
		cfg.cleanup();
	}
});

test("a company session uses its own configured title model", async () => {
	const cfg = configFile({ companyModel: "magpie/group/daily" });
	try {
		const h = harness({ configPath: cfg.path, model: { provider: "magpie", id: "group/pi-company" } });
		await h.start();
		await h.prompt("Add session naming");
		await flush();
		assert.deepEqual(h.calls[0].model, { provider: "magpie", id: "group/daily" });
	} finally {
		cfg.cleanup();
	}
});

test("an unavailable configured model falls back to the session model with a warning", async () => {
	const cfg = configFile({ personalModel: "magpie/group/gone" });
	try {
		const h = harness({ configPath: cfg.path, missingModels: ["magpie/group/gone"] });
		await h.start();
		await h.prompt("Add session naming");
		await flush();
		assert.deepEqual(h.calls[0].model, { provider: "magpie", id: "group/personal" });
		assert.match(h.notifications.at(-1) ?? "", /not available/);
	} finally {
		cfg.cleanup();
	}
});

test("heuristic mode never calls a model", async () => {
	const cfg = configFile({ mode: "heuristic" });
	try {
		const h = harness({ configPath: cfg.path });
		await h.start();
		await h.prompt("Add session naming");
		await flush();
		assert.equal(h.name, "Add session naming");
		assert.equal(h.calls.length, 0);
		assert.deepEqual(h.appended.at(-1), {
			customType: "session-name",
			data: { auto: "Add session naming", done: true },
		});
		await h.command();
		assert.match(h.notifications.at(-1) ?? "", /heuristic/);
	} finally {
		cfg.cleanup();
	}
});
