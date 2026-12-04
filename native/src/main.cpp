#include "whiteboardmbc/geometry.hpp"
#include <cmath>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <string>

namespace {
double parse_number(const char* text) {
    std::size_t consumed = 0;
    const std::string input(text);
    const double value = std::stod(input, &consumed);
    if (consumed != input.size() || !std::isfinite(value)) {
        throw std::invalid_argument("expected a finite number");
    }
    return value;
}
}

int main(int argc, char** argv) {
    if (argc != 5) {
        std::cerr << "Usage: whiteboardmbc-core <x> <y> <width> <height>\n";
        return 2;
    }

    try {
        const auto result = whiteboardmbc::bounds({
            parse_number(argv[1]), parse_number(argv[2]),
            parse_number(argv[3]), parse_number(argv[4])
        });
        std::cout << std::fixed << std::setprecision(2)
                  << "{\"x\":" << result.left
                  << ",\"y\":" << result.top
                  << ",\"width\":" << result.width
                  << ",\"height\":" << result.height << "}\n";
    } catch (const std::exception& error) {
        std::cerr << "Invalid rectangle: " << error.what() << "\n";
        return 1;
    }
    return 0;
}
