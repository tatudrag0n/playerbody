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

class InteractionParserTest {
    @Test
    void parsesAttackUseSlotAndClose() throws Exception {
        InputCommand command = InputCommandParser.parse("""
                {"seq":1,"keys":{"attack":true,"use":true},"select_slot":4,"close_screen":true}
                """);
        assertTrue(command.keys().attack());
        assertTrue(command.keys().use());
        assertEquals(4, command.selectedSlot());
        assertTrue(command.closeScreen());
    }

    @Test
    void interactionFieldsDefaultOff() throws Exception {
        InputCommand command = InputCommandParser.parse("{\"seq\":0}");
        assertFalse(command.keys().attack());
        assertFalse(command.keys().use());
        assertNull(command.selectedSlot());
        assertFalse(command.closeScreen());
    }

    @Test
    void closeScreenFalseIsNotARequest() throws Exception {
        InputCommand command = InputCommandParser.parse("{\"seq\":0,\"close_screen\":false}");
        assertFalse(command.closeScreen());
    }

    @Test
    void slotBoundsAreEnforced() {
        assertCode("invalid_slot", "{\"seq\":1,\"select_slot\":-1}");
        assertCode("invalid_slot", "{\"seq\":1,\"select_slot\":9}");
        assertCode("invalid_field", "{\"seq\":1,\"select_slot\":1.5}");
        assertCode("invalid_field", "{\"seq\":1,\"select_slot\":\"4\"}");
        assertCode("invalid_field", "{\"seq\":1,\"select_slot\":true}");
    }

    @Test
    void interactionFieldTypesAreStrict() {
        assertCode("invalid_keys", "{\"seq\":1,\"keys\":{\"attack\":1}}");
        assertCode("invalid_keys", "{\"seq\":1,\"keys\":{\"use\":\"yes\"}}");
        assertCode("invalid_field", "{\"seq\":1,\"close_screen\":1}");
        assertCode("invalid_field", "{\"seq\":1,\"close_screen\":null}");
    }

    @Test
    void unknownInteractionLikeFieldsStillFail() {
        assertCode("unknown_field", "{\"seq\":1,\"selectSlot\":4}");
        assertCode("unknown_field", "{\"seq\":1,\"keys\":{\"interact\":true}}");
    }

    private static void assertCode(String expectedCode, String json) {
        ProtocolException error = assertThrows(ProtocolException.class, () -> InputCommandParser.parse(json));
        assertEquals(expectedCode, error.code(), error.getMessage());
    }
}

