# Computer Vision Basics

[![Live demos](https://img.shields.io/badge/demos-live-2ea44f?logo=githubpages&logoColor=white)](https://vision.lurz.dev/)
[![Deploy](https://img.shields.io/github/actions/workflow/status/DavidL-11/Computer-Vision-Basics/deploy.yml?branch=main&label=deploy&logo=githubactions&logoColor=white)](https://github.com/DavidL-11/Computer-Vision-Basics/actions/workflows/deploy.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue)](https://github.com/DavidL-11/Computer-Vision-Basics/blob/main/LICENSE)

Interactive computer vision fundamentals: **https://vision.lurz.dev/**

Unofficial study aid, roughly aligned with the *Computer Vision* lecture at FAU Erlangen-Nürnberg. Not affiliated
with or endorsed by FAU.

## Available demos

### 1. Images, Color and Gamma

- [Sampling & quantization](https://vision.lurz.dev/demos/sampling-quantization/)
- [Bayer pattern & demosaicing](https://vision.lurz.dev/demos/bayer-demosaicing/)
- [Color space explorer](https://vision.lurz.dev/demos/color-spaces/)
- [Chroma subsampling](https://vision.lurz.dev/demos/chroma-subsampling/)
- [Gamma](https://vision.lurz.dev/demos/gamma/)

### 2. Image Filtering

- [Convolution & correlation](https://vision.lurz.dev/demos/convolution/)
- [Gaussian & separability](https://vision.lurz.dev/demos/separable-gaussian/)
- [Template matching](https://vision.lurz.dev/demos/template-matching/)
- [Median vs mean filter](https://vision.lurz.dev/demos/median-filter/)
- [Morphology & connected components](https://vision.lurz.dev/demos/morphology/)

### 3. Frequency Domain

- [Aliasing & moiré](https://vision.lurz.dev/demos/aliasing/)
- [Fourier series](https://vision.lurz.dev/demos/fourier-series/)
- [2D Fourier transform](https://vision.lurz.dev/demos/fourier-transform/)
- [Magnitude vs phase](https://vision.lurz.dev/demos/magnitude-phase/)
- [Deconvolution](https://vision.lurz.dev/demos/deconvolution/)
- [JPEG & the DCT](https://vision.lurz.dev/demos/jpeg-dct/)

### 4. Edge Detection

- [Derivatives & noise](https://vision.lurz.dev/demos/edge-derivatives/)
- [Canny edge detector](https://vision.lurz.dev/demos/canny/)

### 5. Corner Detection

- [Autocorrelation surface](https://vision.lurz.dev/demos/autocorrelation/)
- [Harris corner detector](https://vision.lurz.dev/demos/harris/)
- [Harris invariance](https://vision.lurz.dev/demos/harris-invariance/)

### 6. Feature Matching

- [Scale space & DoG](https://vision.lurz.dev/demos/scale-space/)
- [SIFT descriptor](https://vision.lurz.dev/demos/sift-descriptor/)
- [Matching & ratio test](https://vision.lurz.dev/demos/feature-matching/)

### 7. Cameras and Optics

- [Homogeneous coordinates](https://vision.lurz.dev/demos/homogeneous-coordinates/)
- [Pinhole camera: intrinsics & extrinsics](https://vision.lurz.dev/demos/camera-model/)
- [Thin lens & depth of field](https://vision.lurz.dev/demos/depth-of-field/)
- [Vanishing points & horizon](https://vision.lurz.dev/demos/vanishing-points/)
- [Focal length, FOV & orthographic projection](https://vision.lurz.dev/demos/field-of-view/)

### 8. Transformations and Calibration

- [2D transformations](https://vision.lurz.dev/demos/transformations-2d/)
- [SVD visualized](https://vision.lurz.dev/demos/svd/)
- [Line fitting: vertical vs total least squares](https://vision.lurz.dev/demos/line-fitting/)
- [Homography & rectification](https://vision.lurz.dev/demos/homography/)
- [DLT calibration](https://vision.lurz.dev/demos/dlt-calibration/)

### 9. Epipolar Geometry

- [Two-view geometry & epipolar lines](https://vision.lurz.dev/demos/epipolar-geometry/)
- [8-point algorithm](https://vision.lurz.dev/demos/eight-point/)

### 10. Dense Motion Estimation

- [Matching cost surface](https://vision.lurz.dev/demos/matching-cost/)
- [Lucas–Kanade step by step](https://vision.lurz.dev/demos/lucas-kanade/)
- [Coarse-to-fine alignment](https://vision.lurz.dev/demos/coarse-to-fine/)
- [Parametric alignment](https://vision.lurz.dev/demos/parametric-alignment/)
- [Patch-based vs regularized flow](https://vision.lurz.dev/demos/optical-flow/)
- [Motion parallax & focus of expansion](https://vision.lurz.dev/demos/motion-parallax/)

### 11. Stereo Vision

- [Disparity, depth & triangulation](https://vision.lurz.dev/demos/stereo-depth/)
- [Vergence & rectification](https://vision.lurz.dev/demos/rectification/)
- [Scanline matching cost](https://vision.lurz.dev/demos/scanline-matching/)
- [Disparity map](https://vision.lurz.dev/demos/disparity-map/)
- [Random-dot stereogram](https://vision.lurz.dev/demos/random-dot-stereogram/)

### 12. Structured Light

- [Light-plane triangulation](https://vision.lurz.dev/demos/light-plane/)
- [Binary & Gray code patterns](https://vision.lurz.dev/demos/gray-code/)
- [Speckle pattern depth](https://vision.lurz.dev/demos/speckle-depth/)
- [Time of flight](https://vision.lurz.dev/demos/time-of-flight/)

### 13. Surface Reconstruction

- [Iterative closest points (ICP)](https://vision.lurz.dev/demos/icp/)
- [Marching squares](https://vision.lurz.dev/demos/marching-squares/)
- [Marching cubes](https://vision.lurz.dev/demos/marching-cubes/)

## Read the code, too

The algorithms behind the demos are written out by hand instead of calling an image-processing library, so the code
is meant to be read alongside the demos. This is a deliberate choice for learning: the implementations favor clarity
over speed, while staying fast enough for the image sizes in the demos.

- Each demo keeps its math in a small, pure TypeScript module next to its page, e.g.
  [`demos/template-matching/matching.ts`](demos/template-matching/matching.ts) or
  [`demos/fourier-transform/spectrum.ts`](demos/fourier-transform/spectrum.ts). The conventions are documented at the
  top of each file.
- Building blocks shared by several demos are in [`src/shared/`](src/shared/), e.g. linear filtering in
  [`filter.ts`](src/shared/filter.ts), the fast Fourier transform in [`fft.ts`](src/shared/fft.ts) and color
  conversions in [`color.ts`](src/shared/color.ts).
- The `*.test.ts` file next to each module checks the math against definitions and known results. They are a good
  place to see what each function is expected to do.
