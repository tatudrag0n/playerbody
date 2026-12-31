package dev.playerbody.core;

/** One accepted control frame. {@code look} is null when the look direction should not change. */
public record InputCommand(long seq, long leaseMs, Keys keys, Look look) {
}

