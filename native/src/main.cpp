#include "fallmuz/geometry.hpp"
#include <iomanip>
#include <iostream>
#include <stdexcept>
int main(int argc, char** argv) {
    if (argc != 5) {
        std::cerr << "Usage: fallmuz-core <x> <y> <width> <height>\n";
        return 2;
    }
    try {
        const auto r = fallmuz::bounds({
            std::stod(argv[1]), std::stod(argv[2]),
            std::stod(argv[3]), std::stod(argv[4])
        });
        std::cout << std::fixed << std::setprecision(2)
          << "{\"x\":" << r.left << ",\"y\":" << r.top
          << ",\"width\":" << r.width << ",\"height\":" << r.height << "}\n";
    } catch (const std::exception& e) {
        std::cerr << "Invalid rectangle: " << e.what() << "\n";
        return 1;
    }
    return 0;
}
