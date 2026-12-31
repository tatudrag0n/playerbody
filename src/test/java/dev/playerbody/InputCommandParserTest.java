package dev.playerbody;

import dev.playerbody.core.InputCommand;
import dev.playerbody.core.InputCommandParser;
import dev.playerbody.core.ProtocolException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class InputCommandParserTest {
    @Test
    void parsesAFullCommand() throws Exception {
        InputCommand command = InputCommandParser.parse("""
                {"seq":42,"lease_ms":500,"keys":{"forward":true,"sprint":true},"look":{"yaw":270,"pitch":12.5}}
                """);
        assertEquals(42, command.seq());
        assertEquals(500, command.leaseMs());
        assertTrue(command.keys().forward());
        assertTrue(command.keys().sprint());
        assertFalse(command.keys().jump());
        assertEquals(-90.0, command.look().yaw());
        assertEquals(12.5, command.look().pitch());
    }

    @Test
    void defaultsAreNeutralAndShortLeased() throws Exception {
        InputCommand command = InputCommandParser.parse("{\"seq\":0}");
        assertEquals(250, command.leaseMs());
        assertNull(command.look());
        assertFalse(command.keys().forward());
        assertFalse(command.keys().jump());
    }

    @Test
    void pitchIsClampedAndYawIsWrapped() throws Exception {
        InputCommand command = InputCommandParser.parse(
                "{\"seq\":1,\"look\":{\"yaw\":-190,\"pitch\":100}}");
        assertEquals(170.0, command.look().yaw());
        assertEquals(90.0, command.look().pitch());
    }

    @Test
    void rejectsMissingSeq() {
        assertCode("missing_field", "{}");
    }

    @Test
    void rejectsUnknownFieldsInsteadOfIgnoringTypos() {
        assertCode("unknown_field", "{\"seq\":1,\"forwrad\":true}");
        assertCode("unknown_field", "{\"seq\":1,\"keys\":{\"sprnt\":true}}");
        assertCode("unknown_field", "{\"seq\":1,\"look\":{\"yaw\":1,\"pitch\":2,\"roll\":3}}");
    }

    @Test
    void rejectsBadValues() {
        assertCode("invalid_seq", "{\"seq\":-1}");
        assertCode("invalid_lease", "{\"seq\":1,\"lease_ms\":49}");
        assertCode("invalid_lease", "{\"seq\":1,\"lease_ms\":1001}");
        assertCode("invalid_keys", "{\"seq\":1,\"keys\":{\"forward\":1}}");
        assertCode("invalid_field", "{\"seq\":1,\"lease_ms\":250.5}");
        assertCode("missing_field", "{\"seq\":1,\"look\":{\"yaw\":10}}");
        assertCode("invalid_json", "not json");
        assertCode("invalid_request", "[]");
    }

    private static void assertCode(String expectedCode, String json) {
        ProtocolException error = assertThrows(ProtocolException.class, () -> InputCommandParser.parse(json));
        assertEquals(expectedCode, error.code(), error.getMessage());
    }
}

