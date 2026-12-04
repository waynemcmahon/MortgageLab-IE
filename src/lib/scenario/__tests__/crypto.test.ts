import { describe, expect, it } from "vitest";
import { decryptScenario, encryptScenario } from "@/lib/scenario/crypto";

// A low iteration count keeps the tests fast; the default is far higher.
const ITERATIONS = 1000;
const secret = JSON.stringify({ label: "Example", amount: 123_456 });

describe("encryptScenario / decryptScenario", () => {
    it("round-trips with the right password", async () => {
        const encrypted = await encryptScenario(
            secret,
            "correct horse",
            ITERATIONS,
        );

        expect(await decryptScenario(encrypted, "correct horse")).toBe(secret);
    });

    it("returns null for the wrong password", async () => {
        const encrypted = await encryptScenario(
            secret,
            "correct horse",
            ITERATIONS,
        );

        expect(await decryptScenario(encrypted, "wrong horse")).toBeNull();
    });

    it("does not leave the plaintext readable in the payload", async () => {
        const encrypted = await encryptScenario(
            secret,
            "correct horse",
            ITERATIONS,
        );
        const shipped = JSON.stringify(encrypted);

        expect(shipped).not.toContain("Example");
        expect(shipped).not.toContain("123456");
        expect(atob(encrypted.data)).not.toContain("Example");
    });

    it("uses a fresh salt and IV every time", async () => {
        const first = await encryptScenario(
            secret,
            "correct horse",
            ITERATIONS,
        );
        const second = await encryptScenario(
            secret,
            "correct horse",
            ITERATIONS,
        );

        expect(first.salt).not.toBe(second.salt);
        expect(first.iv).not.toBe(second.iv);
        expect(first.data).not.toBe(second.data);
    });

    it("rejects a tampered payload", async () => {
        const encrypted = await encryptScenario(
            secret,
            "correct horse",
            ITERATIONS,
        );
        const flipped = encrypted.data.startsWith("A") ? "B" : "A";
        const tampered = {
            ...encrypted,
            data: flipped + encrypted.data.slice(1),
        };

        expect(await decryptScenario(tampered, "correct horse")).toBeNull();
    });

    it("handles non-ASCII text", async () => {
        const text = "Balance €278,134 — Núa";
        const encrypted = await encryptScenario(text, "pw", ITERATIONS);

        expect(await decryptScenario(encrypted, "pw")).toBe(text);
    });

    it("defaults to a high iteration count", async () => {
        const encrypted = await encryptScenario("x", "pw");

        expect(encrypted.iterations).toBeGreaterThanOrEqual(600_000);
    });
});
