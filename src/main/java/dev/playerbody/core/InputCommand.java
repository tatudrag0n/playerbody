package dev.playerbody.core;

/** One accepted control frame. One-shot fields are null/false when not requested. */
public record InputCommand(long seq, long leaseMs, Keys keys, Look look,
                           Integer selectedSlot, boolean closeScreen) {
}
