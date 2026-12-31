package dev.playerbody;

import dev.playerbody.core.ControlState;
import dev.playerbody.core.InputSnapshot;
import dev.playerbody.core.Keys;
import dev.playerbody.core.Look;
import dev.playerbody.core.PendingLook;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ControlStateTest {
    private static final Keys FORWARD = new Keys(true, false, false, false, false, false, false);

    @Test
    void refusesCommandsUntilAPlayerIsInAWorld() {
        ControlState state = new ControlState();
        assertFalse(state.inWorld());
        assertFalse(state.accept(1, FORWARD, null, 250));
        state.enterWorld();
        assertTrue(state.accept(1, FORWARD, null, 250));
    }

    @Test
    void leaseExpiresAtItsDeadline() {
        long[] now = {0};
        ControlState state = new ControlState(() -> now[0]);
        state.enterWorld();
        state.accept(7, FORWARD, null, 250);

        now[0] = 249_000_000L;
        assertEquals(FORWARD, state.keysForTick(now[0]));
        assertEquals(1, state.snapshot(now[0]).remainingMs());

        now[0] = 250_000_000L;
        assertNull(state.keysForTick(now[0]));
        InputSnapshot expired = state.snapshot(now[0]);
        assertFalse(expired.active());
        assertEquals(0, expired.remainingMs());
        assertEquals(Keys.NONE, expired.keys());
    }

    @Test
    void stopClearsKeysAndPendingLook() {
        long[] now = {0};
        ControlState state = new ControlState(() -> now[0]);
        state.enterWorld();
        state.accept(1, FORWARD, new Look(90, 10), 500);
        state.stop();

        assertNull(state.keysForTick(now[0]));
        assertNull(state.takePendingLook(now[0]));
        assertFalse(state.snapshot(now[0]).active());
    }

    @Test
    void lookIsAppliedExactlyOnce() {
        long[] now = {0};
        ControlState state = new ControlState(() -> now[0]);
        state.enterWorld();
        state.accept(1, Keys.NONE, new Look(-45, 30), 500);

        PendingLook look = state.takePendingLook(now[0]);
        assertNotNull(look);
        assertEquals(-45, look.yaw());
        assertEquals(30, look.pitch());
        assertNull(state.takePendingLook(now[0]));
    }

    @Test
    void newInputWithoutLookDropsAnUnappliedLook() {
        ControlState state = new ControlState(() -> 0);
        state.enterWorld();
        state.accept(1, Keys.NONE, new Look(90, 0), 500);
        state.accept(2, FORWARD, null, 500);
        assertNull(state.takePendingLook(0));
        assertEquals(FORWARD, state.keysForTick(0));
    }

    @Test
    void expiredLookIsNotApplied() {
        long[] now = {0};
        ControlState state = new ControlState(() -> now[0]);
        state.enterWorld();
        state.accept(1, Keys.NONE, new Look(90, 0), 50);
        now[0] = 60_000_000L;
        assertNull(state.takePendingLook(now[0]));
    }

    @Test
    void newLeaseRenewsTheBody() {
        long[] now = {0};
        ControlState state = new ControlState(() -> now[0]);
        state.enterWorld();
        state.accept(1, FORWARD, null, 100);
        now[0] = 80_000_000L;
        state.accept(2, FORWARD, null, 100);
        now[0] = 150_000_000L;
        assertNotNull(state.keysForTick(now[0]));
        now[0] = 180_000_000L;
        assertNull(state.keysForTick(now[0]));
    }

    @Test
    void leavingWorldInvalidatesEverything() {
        ControlState state = new ControlState(() -> 0);
        state.enterWorld();
        state.accept(1, FORWARD, new Look(0, 0), 500);
        state.leaveWorld();
        assertFalse(state.inWorld());
        assertFalse(state.accept(2, FORWARD, null, 500));
        assertNull(state.takePendingLook(0));
        assertEquals(0, state.snapshot(0).seq());
    }

    @Test
    void rejectsLeaseOutsideProtocolBounds() {
        ControlState state = new ControlState(() -> 0);
        state.enterWorld();
        assertThrows(IllegalArgumentException.class, () -> state.accept(1, Keys.NONE, null, 49));
        assertThrows(IllegalArgumentException.class, () -> state.accept(1, Keys.NONE, null, 1001));
    }
}

