export type LuminosityClass = 'V' | 'IV' | 'III' | 'II' | 'Ib' | 'Ia'

export interface MainSequenceRow {
    readonly code: string
    readonly kelvin: number
    readonly radius: number | null
    readonly luminosity: number | null
}

export interface GiantRow {
    readonly type: string
    readonly kelvin: number
    readonly radius: number
}

export interface StarKind {
    readonly name: string
    readonly kelvin: readonly [number, number]
    readonly typicalKelvin: number
    readonly radius: readonly [number, number]
    readonly typicalRadius: number
    readonly rotationDays: number | null
}

export interface RealStar {
    readonly name: string
    readonly luminosityClass: LuminosityClass | null
    readonly kelvin: number
    readonly radius: number
    readonly polarRadius?: number
}

// Kelvin, solar radii, solar luminosities: E. Mamajek's dwarf table v2022.04.16 (Pecaut & Mamajek 2013)
export const MAIN_SEQUENCE = [
    { code: 'O3V', kelvin: 44900, radius: 13.43, luminosity: 661000 },
    { code: 'O4V', kelvin: 42900, radius: 12.13, luminosity: 447000 },
    { code: 'O5V', kelvin: 41400, radius: 11.45, luminosity: 347000 },
    { code: 'O5.5V', kelvin: 40500, radius: 10.71, luminosity: 275000 },
    { code: 'O6V', kelvin: 39500, radius: 10.27, luminosity: 229000 },
    { code: 'O6.5V', kelvin: 38300, radius: 9.82, luminosity: 186000 },
    { code: 'O7V', kelvin: 37100, radius: 9.42, luminosity: 151000 },
    { code: 'O7.5V', kelvin: 36100, radius: 8.95, luminosity: 123000 },
    { code: 'O8V', kelvin: 35100, radius: 8.47, luminosity: 97700 },
    { code: 'O8.5V', kelvin: 34300, radius: 8.06, luminosity: 81300 },
    { code: 'O9V', kelvin: 33300, radius: 7.72, luminosity: 66100 },
    { code: 'O9.5V', kelvin: 31900, radius: 7.5, luminosity: 52500 },
    { code: 'B0V', kelvin: 31400, radius: 7.16, luminosity: 44700 },
    { code: 'B0.5V', kelvin: 29000, radius: 6.48, luminosity: 26900 },
    { code: 'B1V', kelvin: 26000, radius: 5.71, luminosity: 13500 },
    { code: 'B1.5V', kelvin: 24500, radius: 5.02, luminosity: 8130 },
    { code: 'B2V', kelvin: 20600, radius: 4.06, luminosity: 2690 },
    { code: 'B2.5V', kelvin: 18500, radius: 3.89, luminosity: 1580 },
    { code: 'B3V', kelvin: 17000, radius: 3.61, luminosity: 977 },
    { code: 'B4V', kelvin: 16400, radius: 3.46, luminosity: 776 },
    { code: 'B5V', kelvin: 15700, radius: 3.36, luminosity: 589 },
    { code: 'B6V', kelvin: 14500, radius: 3.27, luminosity: 372 },
    { code: 'B7V', kelvin: 14000, radius: 2.94, luminosity: 302 },
    { code: 'B8V', kelvin: 12300, radius: 2.86, luminosity: 155 },
    { code: 'B9V', kelvin: 10700, radius: 2.49, luminosity: 72.4 },
    { code: 'B9.5V', kelvin: 10400, radius: 2.45, luminosity: 63.1 },
    { code: 'A0V', kelvin: 9700, radius: 2.193, luminosity: 38 },
    { code: 'A1V', kelvin: 9300, radius: 2.136, luminosity: 30.9 },
    { code: 'A2V', kelvin: 8800, radius: 2.117, luminosity: 24 },
    { code: 'A3V', kelvin: 8600, radius: 1.861, luminosity: 17 },
    { code: 'A4V', kelvin: 8250, radius: 1.794, luminosity: 13.5 },
    { code: 'A5V', kelvin: 8100, radius: 1.785, luminosity: 12.3 },
    { code: 'A6V', kelvin: 7910, radius: 1.775, luminosity: 11.2 },
    { code: 'A7V', kelvin: 7760, radius: 1.75, luminosity: 10 },
    { code: 'A8V', kelvin: 7590, radius: 1.747, luminosity: 9.12 },
    { code: 'A9V', kelvin: 7400, radius: 1.747, luminosity: 8.32 },
    { code: 'F0V', kelvin: 7220, radius: 1.728, luminosity: 7.24 },
    { code: 'F1V', kelvin: 7020, radius: 1.679, luminosity: 6.17 },
    { code: 'F2V', kelvin: 6820, radius: 1.622, luminosity: 5.13 },
    { code: 'F3V', kelvin: 6750, radius: 1.578, luminosity: 4.68 },
    { code: 'F4V', kelvin: 6670, radius: 1.533, luminosity: 4.17 },
    { code: 'F5V', kelvin: 6550, radius: 1.473, luminosity: 3.63 },
    { code: 'F6V', kelvin: 6350, radius: 1.359, luminosity: 2.69 },
    { code: 'F7V', kelvin: 6280, radius: 1.324, luminosity: 2.45 },
    { code: 'F8V', kelvin: 6180, radius: 1.221, luminosity: 1.95 },
    { code: 'F9V', kelvin: 6050, radius: 1.167, luminosity: 1.66 },
    { code: 'F9.5V', kelvin: 5990, radius: 1.142, luminosity: 1.51 },
    { code: 'G0V', kelvin: 5930, radius: 1.1, luminosity: 1.35 },
    { code: 'G1V', kelvin: 5860, radius: 1.06, luminosity: 1.2 },
    { code: 'G2V', kelvin: 5770, radius: 1.012, luminosity: 1.02 },
    { code: 'G3V', kelvin: 5720, radius: 1.002, luminosity: 0.977 },
    { code: 'G4V', kelvin: 5680, radius: 0.991, luminosity: 0.912 },
    { code: 'G5V', kelvin: 5660, radius: 0.977, luminosity: 0.891 },
    { code: 'G6V', kelvin: 5600, radius: 0.949, luminosity: 0.794 },
    { code: 'G7V', kelvin: 5550, radius: 0.927, luminosity: 0.741 },
    { code: 'G8V', kelvin: 5480, radius: 0.914, luminosity: 0.676 },
    { code: 'G9V', kelvin: 5380, radius: 0.853, luminosity: 0.55 },
    { code: 'K0V', kelvin: 5270, radius: 0.813, luminosity: 0.457 },
    { code: 'K1V', kelvin: 5170, radius: 0.797, luminosity: 0.407 },
    { code: 'K2V', kelvin: 5100, radius: 0.783, luminosity: 0.372 },
    { code: 'K3V', kelvin: 4830, radius: 0.755, luminosity: 0.282 },
    { code: 'K4V', kelvin: 4600, radius: 0.713, luminosity: 0.204 },
    { code: 'K5V', kelvin: 4440, radius: 0.701, luminosity: 0.174 },
    { code: 'K6V', kelvin: 4300, radius: 0.669, luminosity: 0.138 },
    { code: 'K7V', kelvin: 4100, radius: 0.63, luminosity: 0.1 },
    { code: 'K8V', kelvin: 3990, radius: 0.615, luminosity: 0.0871 },
    { code: 'K9V', kelvin: 3930, radius: 0.608, luminosity: 0.0794 },
    { code: 'M0V', kelvin: 3850, radius: 0.588, luminosity: 0.0692 },
    { code: 'M0.5V', kelvin: 3770, radius: 0.544, luminosity: 0.0537 },
    { code: 'M1V', kelvin: 3660, radius: 0.501, luminosity: 0.0407 },
    { code: 'M1.5V', kelvin: 3620, radius: 0.482, luminosity: 0.0363 },
    { code: 'M2V', kelvin: 3560, radius: 0.446, luminosity: 0.0288 },
    { code: 'M2.5V', kelvin: 3470, radius: 0.421, luminosity: 0.0229 },
    { code: 'M3V', kelvin: 3430, radius: 0.361, luminosity: 0.0162 },
    { code: 'M3.5V', kelvin: 3270, radius: 0.3, luminosity: 0.00933 },
    { code: 'M4V', kelvin: 3210, radius: 0.274, luminosity: 0.00724 },
    { code: 'M4.5V', kelvin: 3110, radius: 0.217, luminosity: 0.00398 },
    { code: 'M5V', kelvin: 3060, radius: 0.196, luminosity: 0.00302 },
    { code: 'M5.5V', kelvin: 2930, radius: 0.156, luminosity: 0.00162 },
    { code: 'M6V', kelvin: 2810, radius: 0.137, luminosity: 0.00105 },
    { code: 'M6.5V', kelvin: 2740, radius: 0.126, luminosity: 0.000794 },
    { code: 'M7V', kelvin: 2680, radius: 0.12, luminosity: 0.000646 },
    { code: 'M7.5V', kelvin: 2630, radius: 0.116, luminosity: 0.000575 },
    { code: 'M8V', kelvin: 2570, radius: 0.114, luminosity: 0.000525 },
    { code: 'M8.5V', kelvin: 2420, radius: 0.104, luminosity: 0.000339 },
    { code: 'M9V', kelvin: 2380, radius: 0.102, luminosity: 0.000302 },
    { code: 'M9.5V', kelvin: 2350, radius: 0.101, luminosity: 0.000269 },
    { code: 'L0V', kelvin: 2270, radius: 0.102, luminosity: 0.000251 },
    { code: 'L1V', kelvin: 2160, radius: 0.0995, luminosity: 0.000195 },
    { code: 'L2V', kelvin: 2060, radius: 0.097, luminosity: 0.000151 },
    { code: 'L3V', kelvin: 1920, radius: 0.0942, luminosity: 0.00011 },
    { code: 'L4V', kelvin: 1870, radius: 0.094, luminosity: 9.77e-05 },
    { code: 'L5V', kelvin: 1710, radius: 0.0909, luminosity: 6.31e-05 },
    { code: 'L6V', kelvin: 1550, radius: 0.0891, luminosity: 4.17e-05 },
    { code: 'L7V', kelvin: 1530, radius: 0.0886, luminosity: 3.89e-05 },
    { code: 'L8V', kelvin: 1420, radius: 0.0875, luminosity: 2.82e-05 },
    { code: 'L9V', kelvin: 1370, radius: 0.0877, luminosity: 2.45e-05 },
    { code: 'T0V', kelvin: 1255, radius: 0.098, luminosity: 2.19e-05 },
    { code: 'T1V', kelvin: 1240, radius: 0.1, luminosity: 2.04e-05 },
    { code: 'T2V', kelvin: 1220, radius: 0.1, luminosity: 1.86e-05 },
    { code: 'T3V', kelvin: 1200, radius: 0.102, luminosity: 1.7e-05 },
    { code: 'T4V', kelvin: 1180, radius: 0.101, luminosity: 1.45e-05 },
    { code: 'T4.5V', kelvin: 1170, radius: 0.099, luminosity: 1.26e-05 },
    { code: 'T5V', kelvin: 1160, radius: 0.101, luminosity: 1.12e-05 },
    { code: 'T5.5V', kelvin: 1040, radius: 0.099, luminosity: 9.12e-06 },
    { code: 'T6V', kelvin: 950, radius: 0.1, luminosity: 7.59e-06 },
    { code: 'T7V', kelvin: 825, radius: 0.098, luminosity: 4.27e-06 },
    { code: 'T7.5V', kelvin: 750, radius: 0.095, luminosity: 2.88e-06 },
    { code: 'T8V', kelvin: 680, radius: 0.095, luminosity: 1.95e-06 },
    { code: 'T8.5V', kelvin: 600, radius: 0.097, luminosity: 1.17e-06 },
    { code: 'T9V', kelvin: 560, radius: 0.1, luminosity: 7.08e-07 },
    { code: 'T9.5V', kelvin: 510, radius: null, luminosity: null },
    { code: 'Y0V', kelvin: 450, radius: 0.104, luminosity: 3.02e-07 },
    { code: 'Y0.5V', kelvin: 400, radius: null, luminosity: null },
    { code: 'Y1V', kelvin: 360, radius: null, luminosity: null },
    { code: 'Y1.5V', kelvin: 325, radius: null, luminosity: null },
    { code: 'Y2V', kelvin: 320, radius: null, luminosity: null },
    { code: 'Y4V', kelvin: 250, radius: null, luminosity: null },
] as const satisfies readonly MainSequenceRow[]

// Kelvin and solar radii: Straizys & Kuriliene 1981, Martins et al. 2005 (O), Levesque et al. 2005 (K1–M3 I), van Belle et al. 2021 (K3–M0 III)
export const GIANTS = {
    IV: [
        { type: 'B0', kelvin: 31477, radius: 8.71 },
        { type: 'B1', kelvin: 26485, radius: 7.41 },
        { type: 'B2', kelvin: 23014, radius: 6.31 },
        { type: 'B3', kelvin: 19320, radius: 5.13 },
        { type: 'B5', kelvin: 15417, radius: 3.8 },
        { type: 'B6', kelvin: 14191, radius: 3.63 },
        { type: 'B7', kelvin: 12794, radius: 3.39 },
        { type: 'B8', kelvin: 11508, radius: 3.16 },
        { type: 'B9', kelvin: 10399, radius: 2.95 },
        { type: 'A0', kelvin: 9594, radius: 2.88 },
        { type: 'A1', kelvin: 9397, radius: 2.57 },
        { type: 'A2', kelvin: 9141, radius: 2.51 },
        { type: 'A3', kelvin: 8892, radius: 2.29 },
        { type: 'A5', kelvin: 8395, radius: 2.14 },
        { type: 'A7', kelvin: 7998, radius: 1.95 },
        { type: 'F0', kelvin: 7295, radius: 1.95 },
        { type: 'F2', kelvin: 6998, radius: 1.95 },
        { type: 'F5', kelvin: 6501, radius: 2.04 },
        { type: 'F8', kelvin: 6095, radius: 2.14 },
        { type: 'G0', kelvin: 5888, radius: 2.19 },
        { type: 'G2', kelvin: 5623, radius: 2.4 },
        { type: 'G5', kelvin: 5309, radius: 2.57 },
        { type: 'G8', kelvin: 5070, radius: 2.69 },
        { type: 'K0', kelvin: 4898, radius: 3.02 },
        { type: 'K1', kelvin: 4786, radius: 3.16 },
    ],
    III: [
        { type: 'O3', kelvin: 44537, radius: 16.19 },
        { type: 'O4', kelvin: 42422, radius: 15.61 },
        { type: 'O5', kelvin: 40307, radius: 15.07 },
        { type: 'O6', kelvin: 38192, radius: 14.58 },
        { type: 'O7', kelvin: 36077, radius: 14.14 },
        { type: 'O8', kelvin: 33961, radius: 13.74 },
        { type: 'O9', kelvin: 31846, radius: 13.38 },
        { type: 'O9.5', kelvin: 30789, radius: 13.22 },
        { type: 'B1', kelvin: 26485, radius: 9.33 },
        { type: 'B2', kelvin: 23014, radius: 8.32 },
        { type: 'B3', kelvin: 19320, radius: 6.76 },
        { type: 'B5', kelvin: 15417, radius: 4.79 },
        { type: 'B6', kelvin: 14191, radius: 4.37 },
        { type: 'B7', kelvin: 12794, radius: 4.07 },
        { type: 'B8', kelvin: 11508, radius: 3.8 },
        { type: 'B9', kelvin: 10399, radius: 3.89 },
        { type: 'A0', kelvin: 9594, radius: 3.63 },
        { type: 'A1', kelvin: 9397, radius: 3.39 },
        { type: 'A2', kelvin: 9141, radius: 3.31 },
        { type: 'A3', kelvin: 8892, radius: 3.02 },
        { type: 'A5', kelvin: 8395, radius: 2.82 },
        { type: 'A7', kelvin: 7998, radius: 2.69 },
        { type: 'F0', kelvin: 7295, radius: 2.57 },
        { type: 'F2', kelvin: 6998, radius: 2.57 },
        { type: 'F5', kelvin: 6501, radius: 2.69 },
        { type: 'G2', kelvin: 5495, radius: 6.03 },
        { type: 'G5', kelvin: 5152, radius: 7.59 },
        { type: 'G8', kelvin: 4955, radius: 8.91 },
        { type: 'K0', kelvin: 4797, radius: 10 },
        { type: 'K1', kelvin: 4603, radius: 11.2 },
        { type: 'K2', kelvin: 4446, radius: 13.2 },
        { type: 'K3', kelvin: 4246, radius: 31 },
        { type: 'K4', kelvin: 4102, radius: 41 },
        { type: 'K5', kelvin: 3999, radius: 44 },
        { type: 'M0', kelvin: 3899, radius: 54 },
        { type: 'M1', kelvin: 3802, radius: 60.3 },
        { type: 'M2', kelvin: 3750, radius: 67.6 },
        { type: 'M3', kelvin: 3648, radius: 83.2 },
        { type: 'M4', kelvin: 3548, radius: 95.5 },
        { type: 'M5', kelvin: 3396, radius: 110 },
        { type: 'M6', kelvin: 3251, radius: 145 },
    ],
    II: [
        { type: 'O5', kelvin: 41495, radius: 19.1 },
        { type: 'O6', kelvin: 38459, radius: 18.6 },
        { type: 'O7', kelvin: 35975, radius: 17.8 },
        { type: 'O8', kelvin: 34277, radius: 17 },
        { type: 'O9', kelvin: 32509, radius: 16.6 },
        { type: 'B0', kelvin: 26977, radius: 15.8 },
        { type: 'B1', kelvin: 23496, radius: 15.8 },
        { type: 'B2', kelvin: 20277, radius: 16.2 },
        { type: 'B3', kelvin: 17498, radius: 16.2 },
        { type: 'B5', kelvin: 13709, radius: 18.6 },
        { type: 'B6', kelvin: 12589, radius: 20 },
        { type: 'B7', kelvin: 11695, radius: 19.1 },
        { type: 'B8', kelvin: 10990, radius: 18.2 },
        { type: 'B9', kelvin: 10304, radius: 17 },
        { type: 'A0', kelvin: 9795, radius: 15.8 },
        { type: 'A1', kelvin: 9506, radius: 14.5 },
        { type: 'A2', kelvin: 9204, radius: 14.1 },
        { type: 'A3', kelvin: 8892, radius: 14.5 },
        { type: 'A5', kelvin: 8299, radius: 15.1 },
        { type: 'A7', kelvin: 7889, radius: 16.2 },
        { type: 'F0', kelvin: 7396, radius: 17.4 },
        { type: 'F2', kelvin: 7096, radius: 18.2 },
        { type: 'F5', kelvin: 6501, radius: 20 },
        { type: 'F8', kelvin: 5998, radius: 24 },
        { type: 'G0', kelvin: 5702, radius: 26.9 },
        { type: 'G2', kelvin: 5395, radius: 30.2 },
        { type: 'G5', kelvin: 5000, radius: 36.3 },
        { type: 'G8', kelvin: 4603, radius: 46.8 },
        { type: 'K0', kelvin: 4395, radius: 53.7 },
        { type: 'K1', kelvin: 4295, radius: 58.9 },
        { type: 'K2', kelvin: 4198, radius: 64.6 },
        { type: 'K3', kelvin: 4102, radius: 70.8 },
        { type: 'K5', kelvin: 3846, radius: 107 },
        { type: 'M0', kelvin: 3698, radius: 132 },
        { type: 'M1', kelvin: 3597, radius: 162 },
        { type: 'M2', kelvin: 3499, radius: 186 },
        { type: 'M3', kelvin: 3296, radius: 275 },
    ],
    Ib: [
        { type: 'O3', kelvin: 42233, radius: 18.56 },
        { type: 'O4', kelvin: 40422, radius: 18.99 },
        { type: 'O5', kelvin: 38612, radius: 19.45 },
        { type: 'O6', kelvin: 36801, radius: 19.95 },
        { type: 'O7', kelvin: 34990, radius: 20.49 },
        { type: 'O8', kelvin: 33179, radius: 21.1 },
        { type: 'O9', kelvin: 31368, radius: 21.76 },
        { type: 'O9.5', kelvin: 30463, radius: 22.11 },
        { type: 'B0', kelvin: 26977, radius: 20.9 },
        { type: 'B1', kelvin: 23496, radius: 20.9 },
        { type: 'B2', kelvin: 20277, radius: 23.4 },
        { type: 'B3', kelvin: 17498, radius: 26.9 },
        { type: 'B5', kelvin: 13709, radius: 35.5 },
        { type: 'B6', kelvin: 12589, radius: 38 },
        { type: 'B7', kelvin: 11695, radius: 39.8 },
        { type: 'B8', kelvin: 10990, radius: 41.7 },
        { type: 'B9', kelvin: 10304, radius: 42.7 },
        { type: 'A0', kelvin: 9795, radius: 41.7 },
        { type: 'A1', kelvin: 9506, radius: 39.8 },
        { type: 'A2', kelvin: 9204, radius: 38.9 },
        { type: 'A3', kelvin: 8892, radius: 39.8 },
        { type: 'A5', kelvin: 8299, radius: 41.7 },
        { type: 'A7', kelvin: 7889, radius: 44.7 },
        { type: 'F0', kelvin: 7396, radius: 47.9 },
        { type: 'F2', kelvin: 7096, radius: 52.5 },
        { type: 'F5', kelvin: 6501, radius: 58.9 },
        { type: 'F8', kelvin: 5998, radius: 66.1 },
        { type: 'G0', kelvin: 5702, radius: 74.1 },
        { type: 'G2', kelvin: 5395, radius: 83.2 },
        { type: 'G5', kelvin: 5000, radius: 91.2 },
        { type: 'G8', kelvin: 4603, radius: 107 },
        { type: 'K0', kelvin: 4395, radius: 123 },
        { type: 'K1', kelvin: 4100, radius: 129 },
        { type: 'K2', kelvin: 4015, radius: 141 },
        { type: 'K5', kelvin: 3840, radius: 234 },
        { type: 'M0', kelvin: 3790, radius: 302 },
        { type: 'M1', kelvin: 3745, radius: 355 },
        { type: 'M2', kelvin: 3660, radius: 407 },
        { type: 'M3', kelvin: 3605, radius: 575 },
    ],
    Ia: [
        { type: 'O3', kelvin: 42233, radius: 18.56 },
        { type: 'O4', kelvin: 40422, radius: 18.99 },
        { type: 'O5', kelvin: 38612, radius: 19.45 },
        { type: 'O6', kelvin: 36801, radius: 19.95 },
        { type: 'O7', kelvin: 34990, radius: 20.49 },
        { type: 'O8', kelvin: 33179, radius: 21.1 },
        { type: 'O9', kelvin: 31368, radius: 21.76 },
        { type: 'O9.5', kelvin: 30463, radius: 22.11 },
        { type: 'B0', kelvin: 26977, radius: 34.7 },
        { type: 'B1', kelvin: 23496, radius: 39.8 },
        { type: 'B2', kelvin: 20277, radius: 44.7 },
        { type: 'B3', kelvin: 17498, radius: 49 },
        { type: 'B5', kelvin: 13709, radius: 64.6 },
        { type: 'B6', kelvin: 12589, radius: 69.2 },
        { type: 'B7', kelvin: 11695, radius: 75.9 },
        { type: 'B8', kelvin: 10990, radius: 79.4 },
        { type: 'B9', kelvin: 10304, radius: 85.1 },
        { type: 'A0', kelvin: 9795, radius: 91.2 },
        { type: 'A1', kelvin: 9506, radius: 95.5 },
        { type: 'A2', kelvin: 9204, radius: 102 },
        { type: 'A3', kelvin: 8892, radius: 110 },
        { type: 'A5', kelvin: 8299, radius: 126 },
        { type: 'A7', kelvin: 7889, radius: 155 },
        { type: 'F0', kelvin: 7396, radius: 191 },
        { type: 'F2', kelvin: 7096, radius: 219 },
        { type: 'F5', kelvin: 6501, radius: 257 },
        { type: 'F8', kelvin: 5998, radius: 316 },
        { type: 'G0', kelvin: 5702, radius: 372 },
        { type: 'G2', kelvin: 5395, radius: 437 },
        { type: 'G5', kelvin: 5000, radius: 525 },
        { type: 'G8', kelvin: 4603, radius: 617 },
        { type: 'K0', kelvin: 4395, radius: 646 },
        { type: 'K1', kelvin: 4100, radius: 646 },
        { type: 'K2', kelvin: 4015, radius: 646 },
        { type: 'K5', kelvin: 3840, radius: 776 },
        { type: 'M0', kelvin: 3790, radius: 832 },
        { type: 'M1', kelvin: 3745, radius: 977 },
        { type: 'M2', kelvin: 3660, radius: 1070 },
        { type: 'M3', kelvin: 3605, radius: 1450 },
    ],
} as const satisfies Record<Exclude<LuminosityClass, 'V'>, readonly GiantRow[]>

// Kelvin, solar radii, days: Hamann 2019, Sander 2019, Bergeat 2002, Herczeg 2014, Rivinius 2013, Mamajek
export const KINDS = {
    wn: { name: 'Wolf-Rayet (WN)', kelvin: [35500, 141300], typicalKelvin: 56200, radius: [0.89, 30], typicalRadius: 6, rotationDays: 3.8 },
    wc: { name: 'Wolf-Rayet (WC)', kelvin: [44000, 117000], typicalKelvin: 71000, radius: [0.9, 8.7], typicalRadius: 4, rotationDays: null },
    carbon: { name: 'Carbon star', kelvin: [2105, 3305], typicalKelvin: 2875, radius: [121, 715], typicalRadius: 304, rotationDays: null },
    tTauri: { name: 'T Tauri star', kelvin: [2910, 4870], typicalKelvin: 3590, radius: [0.57, 2.62], typicalRadius: 1.35, rotationDays: 8 },
    be: { name: 'Be star', kelvin: [10400, 31400], typicalKelvin: 20600, radius: [2.45, 11], typicalRadius: 4.06, rotationDays: 0.5 },
    lDwarf: { name: 'L dwarf', kelvin: [1370, 2270], typicalKelvin: 1870, radius: [0.0875, 0.102], typicalRadius: 0.094, rotationDays: 0.158 },
    tDwarf: { name: 'T dwarf', kelvin: [510, 1255], typicalKelvin: 1180, radius: [0.095, 0.102], typicalRadius: 0.101, rotationDays: 0.138 },
    yDwarf: { name: 'Y dwarf', kelvin: [250, 450], typicalKelvin: 450, radius: [0.104, 0.104], typicalRadius: 0.104, rotationDays: 0.302 },
} as const satisfies Record<string, StarKind>

// Days: Ramírez-Agudelo 2013, Dufton 2013, Royer 2007, McQuillan 2014, Tannock 2021
export const ROTATION_DAYS = { O: 2.8, B: 0.73, A: 0.55, F: 5.8, G: 14.9, K: 21.8, M: 28.1, L: 0.158, T: 0.138, Y: 0.302 } as const

// Kelvin (mean) and solar radii (equatorial): per-star papers
export const REAL_STARS = {
    sun: { name: 'Sol (Our Sun)', luminosityClass: 'V', kelvin: 5772, radius: 1 },
    sirius: { name: 'Sirius A', luminosityClass: 'V', kelvin: 9845, radius: 1.713 },
    proxima: { name: 'Proxima Centauri', luminosityClass: 'V', kelvin: 2833, radius: 0.162 },
    rigel: { name: 'Rigel', luminosityClass: 'Ia', kelvin: 12100, radius: 74.1 },
    betelgeuse: { name: 'Betelgeuse', luminosityClass: 'Ia', kelvin: 3650, radius: 764 },
    achernar: { name: 'Achernar', luminosityClass: 'V', kelvin: 15000, radius: 9.16, polarRadius: 6.78 },
    hind: { name: 'R Leporis (Hind\'s Crimson Star)', luminosityClass: null, kelvin: 2290, radius: 718 },
    hlTauri: { name: 'HL Tauri', luminosityClass: null, kelvin: 4000, radius: 7 },
    wr124: { name: 'WR 124', luminosityClass: null, kelvin: 44700, radius: 11.93 },
    luhman16B: { name: 'Luhman 16 B', luminosityClass: null, kelvin: 1320, radius: 0.102 },
    mira: { name: 'Mira A', luminosityClass: 'III', kelvin: 3192, radius: 285 },
    betaPictoris: { name: 'Beta Pictoris', luminosityClass: 'V', kelvin: 8054, radius: 1.53 },
    tabby: { name: 'KIC 8462852 (Tabby\'s Star)', luminosityClass: 'V', kelvin: 6750, radius: 1.58 },
    trappist1: { name: 'TRAPPIST-1', luminosityClass: 'V', kelvin: 2566, radius: 0.1192 },
    tauCeti: { name: 'Tau Ceti', luminosityClass: 'V', kelvin: 5382, radius: 0.801 },
    vega: { name: 'Vega', luminosityClass: 'V', kelvin: 9360, radius: 2.726, polarRadius: 2.418 },
    polaris: { name: 'Polaris Aa', luminosityClass: 'Ib', kelvin: 6015, radius: 46.27 },
    etaCarinae: { name: 'Eta Carinae A', luminosityClass: null, kelvin: 9470, radius: 742 },
} as const satisfies Record<string, RealStar>
export type RealStarId = keyof typeof REAL_STARS

const LETTERS = 'OBAFGKMLTY'

const subtype = (code: string): number => LETTERS.indexOf(code.charAt(0)) * 10 + parseFloat(code.slice(1))

export const classOf = (kelvin: number, luminosityClass: LuminosityClass = 'V'): string => {
    if (luminosityClass === 'V') {
        const distance = (row: MainSequenceRow): number => Math.abs(Math.log(row.kelvin / kelvin))
        let best: MainSequenceRow = MAIN_SEQUENCE[0]
        for (const row of MAIN_SEQUENCE) if (distance(row) < distance(best)) best = row
        return best.code
    }
    const rows: readonly GiantRow[] = GIANTS[luminosityClass]
    const exact = rows.find((row) => row.kelvin === kelvin)
    if (exact) return `${exact.type}${luminosityClass}`
    const next = rows.findIndex((row) => row.kelvin < kelvin)
    const hot = rows[next - 1]
    const cool = rows[next]
    if (!hot || !cool) return `${rows[next === 0 ? 0 : rows.length - 1]!.type}${luminosityClass}`
    const share = Math.log(hot.kelvin / kelvin) / Math.log(hot.kelvin / cool.kelvin)
    const between = Math.round(subtype(hot.type) + share * (subtype(cool.type) - subtype(hot.type)))
    // Giant scales step from K5 straight to M0
    const at = between === 56 || between === 57 ? 55 : between === 58 || between === 59 ? 60 : between
    return `${LETTERS.charAt(Math.floor(at / 10))}${at % 10}${luminosityClass}`
}

export const kelvinOf = (code: string): number | null => {
    const match = /^[OBAFGKMLTY]\d(?:\.5)?(V|IV|III|II|Ib|Ia)$/.exec(code)
    if (!match) return null
    const luminosityClass = match[1] as LuminosityClass
    if (luminosityClass === 'V') return MAIN_SEQUENCE.find((row) => row.code === code)?.kelvin ?? null
    const rows: readonly GiantRow[] = GIANTS[luminosityClass]
    const at = subtype(code)
    const next = rows.findIndex((row) => subtype(row.type) >= at)
    const cool = rows[next]
    if (!cool) return null
    if (subtype(cool.type) === at) return cool.kelvin
    const hot = rows[next - 1]
    if (!hot) return null
    const share = (at - subtype(hot.type)) / (subtype(cool.type) - subtype(hot.type))
    return Math.round(hot.kelvin * (cool.kelvin / hot.kelvin) ** share)
}
