package dev.playerbody.client;

import dev.playerbody.core.ControlState;
import dev.playerbody.core.Keys;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Options;
import net.minecraft.client.player.KeyboardInput;
import net.minecraft.world.entity.player.Input;
import net.minecraft.world.phys.Vec2;

/**
 * A KeyboardInput whose source can be swapped between the real keyboard and the
 * leased agent command. When the lease is absent or expires, vanilla keyboard
 * handling resumes without any special case in the game code.
 */
public final class VirtualInput extends KeyboardInput {
    private final ControlState state;

    public VirtualInput(Options options, ControlState state) {
        super(options);
        this.state = state;
    }

    @Override
    public void tick() {
        Keys keys = state.keysForTick(System.nanoTime());
        // A player cannot walk or look while a screen is open. Fall back to the
        // vanilla keyboard handler in that state, just as for an expired lease.
        if (keys == null || Minecraft.getInstance().gui.screen() != null) {
            super.tick();
            return;
        }

        keyPresses = new Input(
                keys.forward(), keys.backward(), keys.left(), keys.right(),
                keys.jump(), keys.sneak(), keys.sprint());
        float forward = impulse(keys.forward(), keys.backward());
        float strafe = impulse(keys.left(), keys.right());
        if (forward == 0.0f && strafe == 0.0f) {
            moveVector = Vec2.ZERO;
        } else {
            moveVector = new Vec2(strafe, forward).normalized();
        }
    }

    private static float impulse(boolean positive, boolean negative) {
        if (positive == negative) {
            return 0.0f;
        }
        return positive ? 1.0f : -1.0f;
    }
}
