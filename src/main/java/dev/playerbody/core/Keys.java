package dev.playerbody.core;

/** The inputs a vanilla player can hold: movement keys plus attack/use. */
public record Keys(boolean forward, boolean backward, boolean left, boolean right,
                   boolean jump, boolean sneak, boolean sprint, boolean attack, boolean use) {
    public static final Keys NONE = new Keys(false, false, false, false, false, false, false, false, false);

    /** Convenience for callers that only describe movement. */
    public Keys(boolean forward, boolean backward, boolean left, boolean right,
                boolean jump, boolean sneak, boolean sprint) {
        this(forward, backward, left, right, jump, sneak, sprint, false, false);
    }
}
