package dev.playerbody.core;

/** The seven keyboard inputs a vanilla player can hold. */
public record Keys(boolean forward, boolean backward, boolean left, boolean right,
                   boolean jump, boolean sneak, boolean sprint) {
    public static final Keys NONE = new Keys(false, false, false, false, false, false, false);
}

