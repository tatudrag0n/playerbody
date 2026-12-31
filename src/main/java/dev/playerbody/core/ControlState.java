package dev.playerbody.core;

import java.util.function.LongSupplier;

/**
 * Thread-safe control state shared by the HTTP server and the client tick loop.
 *
 * <p>The body is leased, not owned: every command carries a short expiry and the
 * vanilla keyboard takes over again as soon as that lease lapses. This keeps a
 * dead or stalled agent from leaving keys held down forever.</p>
 */
public final class ControlState {
    public static final long MIN_LEASE_MS = 50;
    public static final long MAX_LEASE_MS = 1000;
    public static final long DEFAULT_LEASE_MS = 250;

    private final LongSupplier clock;
    private boolean inWorld;
    private boolean active;
    private long seq;
    private long leaseMs;
    private long expiresAtNanos;
    private Keys keys = Keys.NONE;
    private PendingLook pendingLook;

    public ControlState() {
        this(System::nanoTime);
    }

    /** Visible for tests. */
    public ControlState(LongSupplier clock) {
        this.clock = clock;
    }

    public synchronized boolean inWorld() {
        return inWorld;
    }

    public synchronized void enterWorld() {
        inWorld = true;
    }

    public synchronized void leaveWorld() {
        inWorld = false;
        active = false;
        seq = 0;
        leaseMs = 0;
        expiresAtNanos = 0;
        keys = Keys.NONE;
        pendingLook = null;
    }

    /**
     * Accept a command. Returns false when no player is currently in a world.
     */
    public synchronized boolean accept(long seq, Keys keys, Look look, long leaseMs) {
        if (!inWorld) {
            return false;
        }
        if (leaseMs < MIN_LEASE_MS || leaseMs > MAX_LEASE_MS) {
            throw new IllegalArgumentException("lease_ms out of range");
        }
        this.seq = seq;
        this.leaseMs = leaseMs;
        this.keys = keys == null ? Keys.NONE : keys;
        this.expiresAtNanos = clock.getAsLong() + leaseMs * 1_000_000L;
        this.active = true;
        this.pendingLook = look == null ? null : new PendingLook(seq, look.yaw(), look.pitch());
        return true;
    }

    public synchronized void stop() {
        active = false;
        expiresAtNanos = 0;
        keys = Keys.NONE;
        pendingLook = null;
    }

    public synchronized InputSnapshot snapshot(long nowNanos) {
        boolean isActive = activeAt(nowNanos);
        long remaining = isActive ? Math.max(0, (expiresAtNanos - nowNanos) / 1_000_000L) : 0;
        return new InputSnapshot(seq, leaseMs, remaining, isActive, isActive ? keys : Keys.NONE);
    }

    /**
     * The keys VirtualInput should use for this tick, or null when the vanilla
     * keyboard should handle input instead.
     */
    public synchronized Keys keysForTick(long nowNanos) {
        return activeAt(nowNanos) ? keys : null;
    }

    /** Consume a queued absolute look direction exactly once. */
    public synchronized PendingLook takePendingLook(long nowNanos) {
        if (!activeAt(nowNanos)) {
            pendingLook = null;
            return null;
        }
        PendingLook look = pendingLook;
        pendingLook = null;
        return look;
    }

    private boolean activeAt(long nowNanos) {
        if (active && inWorld && nowNanos >= expiresAtNanos) {
            active = false;
            keys = Keys.NONE;
            pendingLook = null;
        }
        return active && inWorld;
    }
}

