'use strict';
const {defineConfig}=require('@playwright/test');
module.exports=defineConfig({testDir:'./browser-tests',fullyParallel:false,workers:1,timeout:30000,reporter:'list',use:{browserName:'chromium',headless:true}});
