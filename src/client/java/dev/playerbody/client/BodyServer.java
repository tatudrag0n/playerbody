package dev.playerbody.client;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import dev.playerbody.core.ControlState;
import dev.playerbody.core.InputCommand;
import dev.playerbody.core.InputCommandParser;
import dev.playerbody.core.PlayerBody;
import dev.playerbody.core.ProtocolException;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.client.gui.screens.inventory.InventoryScreen;
import net.minecraft.world.inventory.AbstractContainerMenu;
import net.minecraft.world.inventory.ContainerInput;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** Loopback-only HTTP implementation of BodyLink v0. */
public final class BodyServer {
    private static final Logger LOGGER = LoggerFactory.getLogger("playerbody");
    private static final int MAX_BODY_BYTES = 4096;
    private static final long STATE_TIMEOUT_SECONDS = 2;

    private final BodyConfig config;
    private final ControlState control;
    private final Minecraft client;
    private final ObservationBuilder observations;
    private final Gson gson = new Gson();
    private final byte[] expectedToken;

    private HttpServer http;
    private ExecutorService executor;

    public BodyServer(BodyConfig config, ControlState control, Minecraft client) {
        this.config = config;
        this.control = control;
        this.client = client;
        this.observations = new ObservationBuilder(client, config);
        this.expectedToken = config.token().getBytes(StandardCharsets.UTF_8);
    }

    public void start() throws IOException {
        HttpServer server = HttpServer.create(
                new InetSocketAddress(InetAddress.getByName("127.0.0.1"), config.port()), 0);
        server.createContext("/", this::handle);
        ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();
        server.setExecutor(pool);
        server.start();
        this.http = server;
        this.executor = pool;
    }

    public void stop() {
        if (http != null) {
            http.stop(0);
        }
        if (executor != null) {
            executor.close();
        }
    }

    private void handle(HttpExchange exchange) throws IOException {
        try {
            route(exchange);
        } catch (ProtocolException e) {
            sendError(exchange, 400, e.code(), e.getMessage());
        } catch (Exception e) {
            LOGGER.error("PlayerBody: BodyLink request failed", e);
            try {
                sendError(exchange, 500, "internal_error", "Internal server error");
            } catch (IOException ignored) {
                // The client may have disconnected.
            }
        } finally {
            exchange.close();
        }
    }

    private void route(HttpExchange exchange) throws IOException, ProtocolException {
        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod();

        if ("/v0/health".equals(path)) {
            if (!"GET".equals(method)) {
                methodNotAllowed(exchange, "GET");
                return;
            }
            JsonObject health = new JsonObject();
            health.addProperty("ok", true);
            health.addProperty("name", "playerbody");
            health.addProperty("version", PlayerBody.VERSION);
            health.addProperty("protocol", PlayerBody.PROTOCOL);
            sendJson(exchange, 200, health);
            return;
        }

        if (!path.startsWith("/v0/")) {
            sendError(exchange, 404, "not_found", "No such endpoint");
            return;
        }
        if (!authorized(exchange)) {
            exchange.getResponseHeaders().set("WWW-Authenticate", "Bearer");
            sendError(exchange, 401, "unauthorized", "A valid bearer token is required");
            return;
        }

        switch (path) {
            case "/v0/state" -> {
                if (!"GET".equals(method)) {
                    methodNotAllowed(exchange, "GET");
                    return;
                }
                handleState(exchange);
            }
            case "/v0/input" -> {
                if (!"POST".equals(method)) {
                    methodNotAllowed(exchange, "POST");
                    return;
                }
                handleInput(exchange);
            }
            case "/v0/stop" -> {
                if (!"POST".equals(method)) {
                    methodNotAllowed(exchange, "POST");
                    return;
                }
                control.stop();
                JsonObject response = new JsonObject();
                response.addProperty("ok", true);
                sendJson(exchange, 200, response);
            }
            case "/v0/respawn" -> {
                if (!"POST".equals(method)) { methodNotAllowed(exchange, "POST"); return; }
                control.requestRespawn();
                JsonObject response = new JsonObject();
                response.addProperty("ok", true);
                sendJson(exchange, 200, response);
            }
            case "/v0/screen/open" -> {
                if (!"POST".equals(method)) { methodNotAllowed(exchange, "POST"); return; }
                handleScreenOpen(exchange);
            }
            case "/v0/screen/click" -> {
                if (!"POST".equals(method)) { methodNotAllowed(exchange, "POST"); return; }
                handleScreenClick(exchange);
            }
            default -> sendError(exchange, 404, "not_found", "No such endpoint");
        }
    }

    private void handleState(HttpExchange exchange) throws IOException {
        try {
            JsonObject state = client.submit(() -> observations.build(control))
                    .get(STATE_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            sendJson(exchange, 200, state);
        } catch (TimeoutException e) {
            sendError(exchange, 504, "state_timeout", "Client thread did not answer in time");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            sendError(exchange, 503, "interrupted", "State request was interrupted");
        } catch (ExecutionException e) {
            LOGGER.error("PlayerBody: could not build state", e.getCause());
            sendError(exchange, 500, "state_failed", "Could not build state");
        }
    }

    private void handleInput(HttpExchange exchange) throws IOException, ProtocolException {
        String contentType = exchange.getRequestHeaders().getFirst("Content-Type");
        if (contentType == null || !contentType.toLowerCase().startsWith("application/json")) {
            sendError(exchange, 415, "unsupported_media_type", "Content-Type must be application/json");
            return;
        }
        byte[] body = readBody(exchange);
        if (body == null) {
            return;
        }
        InputCommand command = InputCommandParser.parse(new String(body, StandardCharsets.UTF_8));
        if (!control.accept(command.seq(), command.keys(), command.look(),
                command.selectedSlot(), command.closeScreen(), command.leaseMs())) {
            sendError(exchange, 409, "not_in_world", "No player is currently in a world");
            return;
        }
        JsonObject response = new JsonObject();
        response.addProperty("ok", true);
        response.addProperty("accepted_seq", command.seq());
        response.addProperty("lease_remaining_ms", command.leaseMs());
        sendJson(exchange, 200, response);
    }

    private void handleScreenOpen(HttpExchange exchange) throws IOException {
        try {
            client.submit(() -> {
                if (client.player == null) throw new IllegalStateException("No player is in a world");
                if (client.gui.screen() == null) {
                    client.gui.setScreen(new InventoryScreen(client.player));
                }
            }).get(STATE_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            JsonObject response = new JsonObject();
            response.addProperty("ok", true);
            sendJson(exchange, 200, response);
        } catch (TimeoutException e) {
            sendError(exchange, 504, "screen_timeout", "Client thread did not answer in time");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            sendError(exchange, 503, "interrupted", "Screen open request was interrupted");
        } catch (ExecutionException e) {
            sendError(exchange, 409, "screen_open_failed", e.getCause() == null ? "Could not open inventory" : e.getCause().getMessage());
        }
    }

    private void handleScreenClick(HttpExchange exchange) throws IOException, ProtocolException {
        String contentType = exchange.getRequestHeaders().getFirst("Content-Type");
        if (contentType == null || !contentType.toLowerCase().startsWith("application/json")) {
            sendError(exchange, 415, "unsupported_media_type", "Content-Type must be application/json");
            return;
        }
        byte[] body = readBody(exchange);
        if (body == null) return;
        JsonObject request;
        try {
            request = gson.fromJson(new String(body, StandardCharsets.UTF_8), JsonObject.class);
        } catch (JsonParseException e) {
            throw new ProtocolException("bad_request", "Invalid JSON body");
        }
        if (request == null || !request.has("slot")) {
            throw new ProtocolException("bad_request", "slot is required");
        }
        int slot;
        int button;
        try {
            slot = request.get("slot").getAsInt();
            button = request.has("button") ? request.get("button").getAsInt() : 0;
        } catch (RuntimeException e) {
            throw new ProtocolException("bad_request", "slot and button must be integers");
        }
        String mode = request.has("mode") ? request.get("mode").getAsString() : "pickup";
        ContainerInput input = switch (mode) {
            case "pickup" -> ContainerInput.PICKUP;
            case "quick_move" -> ContainerInput.QUICK_MOVE;
            case "swap" -> ContainerInput.SWAP;
            case "throw" -> ContainerInput.THROW;
            default -> throw new ProtocolException("bad_request", "Unsupported screen click mode: " + mode);
        };
        try {
            client.submit(() -> {
                Screen screen = client.gui.screen();
                if (!(screen instanceof AbstractContainerScreen<?> container)) {
                    throw new IllegalStateException("No container screen is open");
                }
                AbstractContainerMenu menu = container.getMenu();
                if (slot < 0 || slot >= menu.slots.size()) {
                    throw new IllegalArgumentException("slot out of range");
                }
                if (client.player == null) throw new IllegalStateException("No player is in a world");
                client.gameMode.handleContainerInput(menu.containerId, slot, button, input, client.player);
            }).get(STATE_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            JsonObject response = new JsonObject();
            response.addProperty("ok", true);
            sendJson(exchange, 200, response);
        } catch (TimeoutException e) {
            sendError(exchange, 504, "screen_timeout", "Client thread did not answer in time");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            sendError(exchange, 503, "interrupted", "Screen click request was interrupted");
        } catch (ExecutionException e) {
            sendError(exchange, 409, "screen_click_failed", e.getCause() == null ? "Could not click slot" : e.getCause().getMessage());
        }
    }

    private byte[] readBody(HttpExchange exchange) throws IOException {
        String length = exchange.getRequestHeaders().getFirst("Content-Length");
        if (length != null) {
            try {
                if (Long.parseLong(length) > MAX_BODY_BYTES) {
                    sendError(exchange, 413, "payload_too_large", "Request body is too large");
                    return null;
                }
            } catch (NumberFormatException ignored) {
                // readNBytes below enforces the actual limit
            }
        }
        byte[] bytes = exchange.getRequestBody().readNBytes(MAX_BODY_BYTES + 1);
        if (bytes.length > MAX_BODY_BYTES) {
            sendError(exchange, 413, "payload_too_large", "Request body is too large");
            return null;
        }
        return bytes;
    }

    private boolean authorized(HttpExchange exchange) {
        String header = exchange.getRequestHeaders().getFirst("Authorization");
        if (header == null || header.length() < 7 || !header.regionMatches(true, 0, "Bearer ", 0, 7)) {
            return false;
        }
        byte[] presented = header.substring(7).trim().getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(presented, expectedToken);
    }

    private void methodNotAllowed(HttpExchange exchange, String allowed) throws IOException {
        exchange.getResponseHeaders().set("Allow", allowed);
        sendError(exchange, 405, "method_not_allowed", "Use " + allowed);
    }

    private void sendError(HttpExchange exchange, int status, String code, String message) throws IOException {
        JsonObject error = new JsonObject();
        error.addProperty("code", code);
        error.addProperty("message", message);
        JsonObject response = new JsonObject();
        response.addProperty("ok", false);
        response.add("error", error);
        sendJson(exchange, status, response);
    }

    private void sendJson(HttpExchange exchange, int status, JsonElement body) throws IOException {
        byte[] bytes = gson.toJson(body).getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.getResponseBody().flush();
    }
}
