import { describe, expect, it } from "vitest";
import { normalizeVaultPath, parentVaultPath, remapVaultPath } from "../src/lib/vault-path";

describe("vault path helpers", () => {
  it("resolves ordinary relative Markdown links from the note folder", () => {
    expect(normalizeVaultPath("Projects/Current.md", "./Plan.md")).toBe("Projects/Plan.md");
    expect(normalizeVaultPath("Projects/Current.md", "../Research/Plan.md")).toBe("Research/Plan.md");
    expect(normalizeVaultPath("Current.md", "Research/Plan.md")).toBe("Research/Plan.md");
  });

  it("supports vault-root links and Windows separators", () => {
    expect(normalizeVaultPath("Projects/Current.md", "/Index.md")).toBe("Index.md");
    expect(normalizeVaultPath("Projects\\Current.md", ".\\Plan.md")).toBe("Projects/Plan.md");
  });

  it("does not allow links to escape the vault or use unsafe path characters", () => {
    expect(normalizeVaultPath("Current.md", "../outside.md")).toBeNull();
    expect(normalizeVaultPath("Current.md", "/../../outside.md")).toBeNull();
    expect(normalizeVaultPath("Current.md", "folder/Bad:Name.md")).toBeNull();
    expect(normalizeVaultPath("Current.md", "")).toBeNull();
  });

  it("extracts parent folders and remaps renamed folder descendants", () => {
    expect(parentVaultPath("Projects/Current.md")).toBe("Projects");
    expect(parentVaultPath("Current.md")).toBe("");
    expect(remapVaultPath("Projects/Sub/Current.md", "Projects", "Archive")).toBe("Archive/Sub/Current.md");
    expect(remapVaultPath("Other/Current.md", "Projects", "Archive")).toBe("Other/Current.md");
  });
});
