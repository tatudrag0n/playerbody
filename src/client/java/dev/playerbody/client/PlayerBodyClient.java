package dev.playerbody.client;

import dev.playerbody.core.ControlState;
import dev.playerbody.core.PendingLook;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.LocalPlayer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;

public final class PlayerBodyClient implements ClientModInitializer {
    public static final Logger LOGGER = LoggerFactory.getLogger("playerbody");

    private ControlState control;
    private BodyServer server;
    private LocalPlayer lastPlayer;
    private ClientLevel lastLevel;
    private final InteractionController interaction = new InteractionController();

    @Override
    public void onInitializeClient() {
        BodyConfig config;
        try {
            config = BodyConfig.load(FabricLoader.getInstance().getConfigDir());
        } catch (IOException e) {
            LOGGER.error("PlayerBody: could not load config; BodyLink is disabled", e);
            return;
        }
        if (!config.enabled()) {
            LOGGER.info("PlayerBody: disabled in config/playerbody.properties");
            return;
        }

        control = new ControlState();
        server = new BodyServer(config, control, Minecraft.getInstance());
        try {
            server.start();
        } catch (IOException e) {
            LOGGER.error("PlayerBody: could not start BodyLink on 127.0.0.1:{}", config.port(), e);
            return;
        }

        ClientTickEvents.START_CLIENT_TICK.register(this::onStartTick);
        LOGGER.info("PlayerBody: BodyLink v0 listening on http://127.0.0.1:{}", config.port());
        LOGGER.info("PlayerBody: bearer token file: {}", FabricLoader.getInstance().getConfigDir().resolve("playerbody.token"));
    }

    private void onStartTick(Minecraft client) {
        LocalPlayer player = client.player;
        if (player == null || client.level == null) {
            interaction.release(client);
            if (control.inWorld()) {
                control.leaveWorld();
            }
            lastPlayer = null;
            lastLevel = null;
            return;
        }

        if (player != lastPlayer || client.level != lastLevel) {
            // A new world/player never inherits keys or a look request from the old one.
            interaction.release(client);
            control.leaveWorld();
            control.enterWorld();
            lastPlayer = player;
            lastLevel = client.level;
            LOGGER.info("PlayerBody: attached to player {}", player.getGameProfile().name());
        }

        if (!(player.input instanceof VirtualInput)) {
            player.input = new VirtualInput(client.options, control);
        }

        long now = System.nanoTime();

        if (control.takePendingRespawn() && player.isDeadOrDying()) {
            player.respawn();
        }

        // close_screen is the only one-shot that works while a screen is open.
        if (control.takePendingCloseScreen(now) && client.gui.screen() != null) {
            client.gui.setScreen(null);
        }

        boolean screenOpen = client.gui.screen() != null;
        PendingLook look = control.takePendingLook(now);
        if (look != null && !screenOpen) {
            player.setYRot((float) look.yaw());
            player.setXRot((float) look.pitch());
            player.setYHeadRot((float) look.yaw());
            player.setYBodyRot((float) look.yaw());
        }

        Integer slot = control.takePendingSlot(now);
        if (slot != null && !screenOpen) {
            player.getInventory().setSelectedSlot(slot);
        }

        // Refresh the crosshair hit result on the client tick. Rendering may be
        // throttled for a background window, but interaction must not use a stale target.
        if (!screenOpen) {
            client.pick(1.0F);
        }

        // Feed the vanilla attack/use KeyMappings before handleKeybinds runs.
        interaction.tick(client, control, screenOpen);
    }
}
