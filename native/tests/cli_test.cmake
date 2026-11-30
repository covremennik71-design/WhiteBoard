execute_process(
  COMMAND "${PROGRAM}" 10 20 300 180
  RESULT_VARIABLE valid_result
  OUTPUT_VARIABLE valid_output
  ERROR_VARIABLE valid_error
)
string(STRIP "${valid_output}" valid_output)
if(NOT valid_result EQUAL 0)
  message(FATAL_ERROR "Valid CLI input failed: ${valid_error}")
endif()
if(NOT valid_output STREQUAL "{\"x\":10.00,\"y\":20.00,\"width\":300.00,\"height\":180.00}")
  message(FATAL_ERROR "Unexpected CLI output: ${valid_output}")
endif()

execute_process(
  COMMAND "${PROGRAM}" "12px" 20 300 180
  RESULT_VARIABLE invalid_result
  OUTPUT_VARIABLE invalid_output
  ERROR_VARIABLE invalid_error
)
if(invalid_result EQUAL 0)
  message(FATAL_ERROR "CLI accepted a malformed numeric argument.")
endif()
if(NOT invalid_error MATCHES "Invalid rectangle")
  message(FATAL_ERROR "CLI returned an unexpected error: ${invalid_error}")
endif()
