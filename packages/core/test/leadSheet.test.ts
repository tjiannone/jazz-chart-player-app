import { describe, expect, it } from "vitest";
import { tidyChordSymbol } from "../src";

describe("lead sheet reading", () => {
  it("tidies the ways a chord is spelled", () => {
    expect(tidyChordSymbol("C-7")).toBe("Cm7");
    expect(tidyChordSymbol("E-7b5")).toBe("Em7b5");
    expect(tidyChordSymbol("B♭maj7")).toBe("Bbmaj7");
    // The printed triangle can come back as any of several look-alike characters.
    for (const triangle of ["Δ", "∆", "△", "▵"]) expect(tidyChordSymbol(`B♭${triangle}7`)).toBe("Bbmaj7");
    expect(tidyChordSymbol("E∅7")).toBe("Eø7");
    expect(tidyChordSymbol("Eº7")).toBe("E°7");
    expect(tidyChordSymbol("Bb-7")).toBe("Bbm7");
    expect(tidyChordSymbol("A♭7(♯11)")).toBe("Ab7(#11)");
    expect(tidyChordSymbol("FΔ")).toBe("Fmaj7");
    expect(tidyChordSymbol("Cmi7")).toBe("Cm7");
  });
});
