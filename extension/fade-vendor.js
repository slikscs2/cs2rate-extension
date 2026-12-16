// ../../../../../../AppData/Local/Temp/cs2rate-fade-2.0.0/package/dist/esm/modules/RandomNumberGenerator.js
var RandomNumberGenerator = class {
  constructor() {
    this.mIdum = 0;
    this.mIy = 0;
    this.mIv = [];
    this.NTAB = 32;
    this.IA = 16807;
    this.IM = 2147483647;
    this.IQ = 127773;
    this.IR = 2836;
    this.NDIV = 1 + (this.IM - 1) / this.NTAB;
    this.AM = 1 / this.IM;
    this.RNMX = 1 - 12e-8;
  }
  setSeed(seed) {
    this.mIdum = seed;
    if (seed >= 0) {
      this.mIdum = -seed;
    }
    this.mIy = 0;
  }
  generateRandomNumber() {
    let k;
    let j;
    if (this.mIdum <= 0 || this.mIy === 0) {
      if (-this.mIdum < 1) {
        this.mIdum = 1;
      } else {
        this.mIdum = -this.mIdum;
      }
      for (j = this.NTAB + 7; j >= 0; j -= 1) {
        k = Math.floor(this.mIdum / this.IQ);
        this.mIdum = Math.floor(this.IA * (this.mIdum - k * this.IQ) - this.IR * k);
        if (this.mIdum < 0) {
          this.mIdum += this.IM;
        }
        if (j < this.NTAB) {
          this.mIv[j] = this.mIdum;
        }
      }
      [this.mIy] = this.mIv;
    }
    k = Math.floor(this.mIdum / this.IQ);
    this.mIdum = Math.floor(this.IA * (this.mIdum - k * this.IQ) - this.IR * k);
    if (this.mIdum < 0) {
      this.mIdum += this.IM;
    }
    j = Math.floor(this.mIy / this.NDIV);
    this.mIy = Math.floor(this.mIv[j]);
    this.mIv[j] = this.mIdum;
    return this.mIy;
  }
  randomFloat(low, high) {
    let float = this.AM * this.generateRandomNumber();
    if (float > this.RNMX) {
      float = this.RNMX;
    }
    return float * (high - low) + low;
  }
};
var RandomNumberGenerator_default = RandomNumberGenerator;

// ../../../../../../AppData/Local/Temp/cs2rate-fade-2.0.0/package/dist/esm/modules/BaseCalculator.js
var BaseCalculator = class {
  constructor() {
    this.minPercentage = 80;
  }
  getSupportedWeapons() {
    return this.weapons;
  }
  getFadePercentage(weapon, seed) {
    const percentages = this.getFadePercentages(weapon);
    return percentages[seed];
  }
  getAllFadePercentages() {
    return this.weapons.map((weapon) => ({
      weapon,
      percentages: this.getFadePercentages(weapon)
    }));
  }
  getFadePercentages(weapon) {
    if (!this.weapons.includes(weapon)) {
      throw new Error(`The weapon "${weapon}" is currently not supported.`);
    }
    const config = this.configs[weapon] || this.configs.default;
    const rawResults = [];
    const maxSeed = this.tradeUpWeapons.includes(weapon) ? 1e3 : 999;
    for (let i = 0; i <= maxSeed; i += 1) {
      const randomNumberGenerator = new RandomNumberGenerator_default();
      randomNumberGenerator.setSeed(i);
      const xOffset = randomNumberGenerator.randomFloat(config.pattern_offset_x_start, config.pattern_offset_x_end);
      randomNumberGenerator.randomFloat(config.pattern_offset_y_start, config.pattern_offset_y_end);
      const rotation = randomNumberGenerator.randomFloat(config.pattern_rotate_start, config.pattern_rotate_end);
      let rawResult;
      const usesRotation = config.pattern_rotate_start !== config.pattern_rotate_end;
      const usesXOffset = config.pattern_offset_x_start !== config.pattern_offset_x_end;
      if (usesRotation && usesXOffset) {
        rawResult = rotation * xOffset;
      } else if (usesRotation) {
        rawResult = rotation;
      } else {
        rawResult = xOffset;
      }
      rawResults.push(rawResult);
    }
    const isReversed = this.reversedWeapons.includes(weapon);
    let bestResult;
    let worstResult;
    if (isReversed) {
      bestResult = Math.min(...rawResults);
      worstResult = Math.max(...rawResults);
    } else {
      bestResult = Math.max(...rawResults);
      worstResult = Math.min(...rawResults);
    }
    const resultRange = worstResult - bestResult;
    const percentageResults = rawResults.map((rawResult) => (worstResult - rawResult) / resultRange);
    const sortedPercentageResults = [...percentageResults].sort((a, b) => a - b);
    return percentageResults.map((percentageResult, i) => ({
      seed: i,
      percentage: this.minPercentage + percentageResult * (100 - this.minPercentage),
      ranking: Math.min(sortedPercentageResults.indexOf(percentageResult) + 1, sortedPercentageResults.length - sortedPercentageResults.indexOf(percentageResult))
    }));
  }
};
var BaseCalculator_default = BaseCalculator;

// ../../../../../../AppData/Local/Temp/cs2rate-fade-2.0.0/package/dist/esm/modules/FadeCalculator.js
var FadeCalculator = class extends BaseCalculator_default {
  constructor() {
    super(...arguments);
    this.weapons = [
      "AWP",
      "Bayonet",
      "Bowie Knife",
      "Butterfly Knife",
      "Classic Knife",
      "Falchion Knife",
      "Flip Knife",
      "Glock-18",
      "Gut Knife",
      "Huntsman Knife",
      "Karambit",
      "Kukri Knife",
      "M4A1-S",
      "M9 Bayonet",
      "MAC-10",
      "MP7",
      "Navaja Knife",
      "Nomad Knife",
      "Paracord Knife",
      "R8 Revolver",
      "Shadow Daggers",
      "Skeleton Knife",
      "Stiletto Knife",
      "Survival Knife",
      "Talon Knife",
      "UMP-45",
      "Ursus Knife"
    ];
    this.reversedWeapons = [
      "AWP",
      "Karambit",
      "MP7",
      "Talon Knife"
    ];
    this.tradeUpWeapons = [
      "AWP",
      "Bayonet",
      "Bowie Knife",
      "Butterfly Knife",
      "Classic Knife",
      "Falchion Knife",
      "Flip Knife",
      "Glock-18",
      "Gut Knife",
      "Huntsman Knife",
      "Karambit",
      "Kukri Knife",
      "M4A1-S",
      "M9 Bayonet",
      "MAC-10",
      "MP7",
      "Navaja Knife",
      "Nomad Knife",
      "Paracord Knife",
      "R8 Revolver",
      "Shadow Daggers",
      "Skeleton Knife",
      "Stiletto Knife",
      "Survival Knife",
      "Talon Knife",
      "UMP-45",
      "Ursus Knife"
    ];
    this.configs = {
      default: {
        pattern_offset_x_start: -0.7,
        pattern_offset_x_end: -0.7,
        pattern_offset_y_start: -0.7,
        pattern_offset_y_end: -0.7,
        pattern_rotate_start: -55,
        pattern_rotate_end: -65
      },
      MP7: {
        pattern_offset_x_start: -0.9,
        pattern_offset_x_end: -0.3,
        pattern_offset_y_start: -0.7,
        pattern_offset_y_end: -0.5,
        pattern_rotate_start: -55,
        pattern_rotate_end: -65
      },
      "M4A1-S": {
        pattern_offset_x_start: -0.14,
        pattern_offset_x_end: 0.05,
        pattern_offset_y_start: 0,
        pattern_offset_y_end: 0,
        pattern_rotate_start: -45,
        pattern_rotate_end: -45
      }
    };
  }
};
var FadeCalculator_default = FadeCalculator;

// ../../../../../../AppData/Local/Temp/cs2rate-fade-2.0.0/package/dist/esm/modules/AmberFadeCalculator.js
var AmberFadeCalculator = class extends BaseCalculator_default {
  constructor() {
    super(...arguments);
    this.weapons = [
      "AUG",
      "Galil AR",
      "MAC-10",
      "P2000",
      "R8 Revolver",
      "Sawed-Off"
    ];
    this.reversedWeapons = [];
    this.tradeUpWeapons = [
      "AUG",
      "Galil AR",
      "MAC-10",
      "P2000",
      "R8 Revolver",
      "Sawed-Off"
    ];
    this.configs = {
      default: {
        pattern_offset_x_start: -0.7,
        pattern_offset_x_end: -0.7,
        pattern_offset_y_start: -0.7,
        pattern_offset_y_end: -0.7,
        pattern_rotate_start: -55,
        pattern_rotate_end: -65
      }
    };
  }
};
var AmberFadeCalculator_default = AmberFadeCalculator;

// ../../../../../../AppData/Local/Temp/cs2rate-fade-2.0.0/package/dist/esm/modules/AcidFadeCalculator.js
var AcidFadeCalculator = class extends BaseCalculator_default {
  constructor() {
    super(...arguments);
    this.weapons = [
      "SSG 08"
    ];
    this.reversedWeapons = [
      "SSG 08"
    ];
    this.tradeUpWeapons = [
      "SSG 08"
    ];
    this.configs = {
      default: {
        pattern_offset_x_start: -2.4,
        pattern_offset_x_end: -2.1,
        pattern_offset_y_start: 0,
        pattern_offset_y_end: 0,
        pattern_rotate_start: -55,
        pattern_rotate_end: -65
      }
    };
  }
};
var AcidFadeCalculator_default = AcidFadeCalculator;

// ../../../../../../AppData/Local/Temp/cs2rate-fade-2.0.0/package/dist/esm/index.js
var FadeCalculator2 = new FadeCalculator_default();
var AmberFadeCalculator2 = new AmberFadeCalculator_default();
var AcidFadeCalculator2 = new AcidFadeCalculator_default();
export {
  AcidFadeCalculator2 as AcidFadeCalculator,
  AmberFadeCalculator2 as AmberFadeCalculator,
  FadeCalculator2 as FadeCalculator
};
