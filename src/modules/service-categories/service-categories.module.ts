import { Module } from '@nestjs/common';
import { ServiceCategoriesController } from './service-categories.controller.js';
import { ServiceCategoriesService } from './service-categories.service.js';

@Module({ controllers: [ServiceCategoriesController], providers: [ServiceCategoriesService], exports: [ServiceCategoriesService] })
export class ServiceCategoriesModule {}
